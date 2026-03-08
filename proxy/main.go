package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/heimdallproxy/proxy/internal/asciicast"
	"golang.org/x/crypto/ssh"
)

const (
	defaultListenAddr = ":2222"
	defaultAPIURL    = "http://localhost:8000"
)

type config struct {
	ListenAddr string
	APIURL     string
	ReplayDir  string
	HostKeyDir string
}

type validateResponse struct {
	UserID               string `json:"user_id"`
	Username             string `json:"username"`
	AssetID              string `json:"asset_id"`
	AssetHostname        string `json:"asset_hostname"`
	AssetIP              string `json:"asset_ip"`
	AssetPort            int    `json:"asset_port"`
	AccountUsername      string `json:"account_username"`
	AccountCredentialRef string `json:"account_credential_ref"`
	AccountPassword      string `json:"account_password"`
}

type sessionStartRequest struct {
	ConnectionToken string `json:"connection_token"`
	ClientIP       string `json:"client_ip,omitempty"`
}

type sessionStartResponse struct {
	SessionID string `json:"session_id"`
}

func main() {
	cfg := config{
		ListenAddr: getEnv("HEIMDALL_LISTEN", defaultListenAddr),
		APIURL:     strings.TrimSuffix(getEnv("HEIMDALL_API_URL", defaultAPIURL), "/"),
		ReplayDir:  getEnv("HEIMDALL_REPLAY_DIR", "/var/heimdall/replays"),
		HostKeyDir: getEnv("HEIMDALL_HOST_KEY_DIR", filepath.Dir(getEnv("HEIMDALL_REPLAY_DIR", "/var/heimdall/replays"))),
	}
	if err := os.MkdirAll(cfg.ReplayDir, 0755); err != nil {
		log.Printf("warning: replay dir %s: %v", cfg.ReplayDir, err)
	}

	serverConfig := &ssh.ServerConfig{
		NoClientAuth: false,
		PasswordCallback: func(conn ssh.ConnMetadata, password []byte) (*ssh.Permissions, error) {
			token := string(password)
			if token == "" {
				return nil, fmt.Errorf("connection token required as password (get token from web UI)")
			}
			// Validate token via API before accepting
			_, err := validateToken(cfg.APIURL, token, "")
			if err != nil {
				return nil, err
			}
			return &ssh.Permissions{Extensions: map[string]string{"token": token}}, nil
		},
		PublicKeyCallback: func(conn ssh.ConnMetadata, key ssh.PublicKey) (*ssh.Permissions, error) {
			return nil, fmt.Errorf("public key auth disabled, use password with connection token")
		},
	}

	privateKey, err := loadOrCreateHostKey(cfg.HostKeyDir)
	if err != nil {
		log.Fatalf("host key: %v", err)
	}
	serverConfig.AddHostKey(privateKey)

	listener, err := net.Listen("tcp", cfg.ListenAddr)
	if err != nil {
		log.Fatalf("listen %s: %v", cfg.ListenAddr, err)
	}
	log.Printf("HeimdallProxy SSH listening on %s", cfg.ListenAddr)

	for {
		tcpConn, err := listener.Accept()
		if err != nil {
			log.Printf("accept: %v", err)
			continue
		}
		go func() {
			if err := handleSSH(tcpConn, serverConfig, &cfg); err != nil {
				log.Printf("handle ssh: %v", err)
			}
		}()
	}
}

func handleSSH(tcpConn net.Conn, serverConfig *ssh.ServerConfig, cfg *config) error {
	defer tcpConn.Close()

	sshConn, chans, reqs, err := ssh.NewServerConn(tcpConn, serverConfig)
	if err != nil {
		return err
	}
	defer sshConn.Close()

	// Connection token from auth (stored in Permissions by PasswordCallback)
	token := sshConn.Permissions.Extensions["token"]
	if token == "" {
		return fmt.Errorf("no token in session")
	}

	// Validate token and get asset info
	info, err := validateToken(cfg.APIURL, token, tcpConn.RemoteAddr().String())
	if err != nil {
		return err
	}

	// Start session via API
	sessionID, err := startSession(cfg.APIURL, token, tcpConn.RemoteAddr().String())
	if err != nil {
		return err
	}

	// Replay file path (.cast)
	replayPath := filepath.Join(cfg.ReplayDir, sessionID+".cast")
	recorder, err := asciicast.NewRecorder(replayPath)
	if err != nil {
		log.Printf("replay recorder: %v", err)
	}
	var recorderMu sync.Mutex

	go ssh.DiscardRequests(reqs)

	for ch := range chans {
		if ch.ChannelType() != "session" {
			ch.Reject(ssh.UnknownChannelType, "unknown channel type")
			continue
		}
		channel, reqs2, err := ch.Accept()
		if err != nil {
			continue
		}
		go ssh.DiscardRequests(reqs2)

		// Handle session (PTY + shell)
		handleChannel(sessionID, channel, info, cfg, token, &recorder, &recorderMu)
		endSession(cfg.APIURL, sessionID, 0, replayPath)
		return nil
	}

	endSession(cfg.APIURL, sessionID, 0, replayPath)
	return nil
}

func handleChannel(sessionID string, channel ssh.Channel, info *validateResponse, cfg *config, token string, recorder **asciicast.Recorder, recorderMu *sync.Mutex) {
	defer channel.Close()
	if recorder != nil && *recorder != nil {
		defer (*recorder).Close()
	}

	// Connect to target via SSH (password from API per-asset, or env fallback)
	targetPassword := info.AccountPassword
	if targetPassword == "" {
		targetPassword = getEnv("HEIMDALL_TARGET_PASSWORD", "")
	}
	targetAddr := fmt.Sprintf("%s:%d", info.AssetIP, info.AssetPort)
	if targetPassword == "" {
		msg := "no target password: set HEIMDALL_TARGET_PASSWORD or set the asset account password in the API (Admin → asset account)"
		log.Printf("dial target %s: %s", targetAddr, msg)
		channel.Write([]byte(fmt.Sprintf("HeimdallProxy: %s\r\n", msg)))
		return
	}
	// Offer both password and keyboard-interactive; some targets (e.g. macOS) only accept keyboard-interactive
	log.Printf("connecting to %s as %s", targetAddr, info.AccountUsername)
	passwordAuth := ssh.Password(targetPassword)
	keyboardInteractive := ssh.KeyboardInteractive(func(user, instruction string, questions []string, echos []bool) ([]string, error) {
		answers := make([]string, len(questions))
		for i := range questions {
			answers[i] = targetPassword
		}
		return answers, nil
	})
	targetConfig := &ssh.ClientConfig{
		User: info.AccountUsername,
		Auth: []ssh.AuthMethod{
			passwordAuth,
			keyboardInteractive,
		},
		HostKeyCallback: ssh.InsecureIgnoreHostKey(),
		Timeout:         10 * time.Second,
	}

	targetConn, err := ssh.Dial("tcp", targetAddr, targetConfig)
	if err != nil {
		log.Printf("dial target %s as %s: %v", targetAddr, info.AccountUsername, err)
		hint := "check username/password (Assets → Set username/password or HEIMDALL_TARGET_PASSWORD). On the target ensure sshd allows auth: PasswordAuthentication yes or KbdInteractiveAuthentication yes in sshd_config, then restart sshd."
		channel.Write([]byte(fmt.Sprintf("HeimdallProxy: failed to connect to %s: %v\r\n%s\r\n", info.AssetHostname, err, hint)))
		return
	}
	defer targetConn.Close()

	targetSession, err := targetConn.NewSession()
	if err != nil {
		log.Printf("target session: %v", err)
		return
	}
	defer targetSession.Close()

	modes := ssh.TerminalModes{
		ssh.ECHO:          1,
		ssh.ECHOCTL:       0,
		ssh.TTY_OP_ISPEED: 14400,
		ssh.TTY_OP_OSPEED: 14400,
	}
	if err := targetSession.RequestPty("xterm", 80, 40, modes); err != nil {
		log.Printf("target pty: %v", err)
		return
	}

	targetStdin, _ := targetSession.StdinPipe()
	targetStdout, _ := targetSession.StdoutPipe()
	targetStderr, _ := targetSession.StderrPipe()
	if err := targetSession.Shell(); err != nil {
		log.Printf("target shell: %v", err)
		return
	}

	// User input: channel -> targetStdin + record
	go func() {
		buf := make([]byte, 32*1024)
		for {
			n, err := channel.Read(buf)
			if n > 0 {
				recorderMu.Lock()
				if *recorder != nil {
					(*recorder).Write(buf[:n])
				}
				recorderMu.Unlock()
				targetStdin.Write(buf[:n])
			}
			if err != nil {
				return
			}
		}
	}()

	// Target stdout -> channel + record
	go func() {
		multiOut := io.MultiWriter(channel, &recorderWriter{recorder: recorder, recorderMu: recorderMu})
		io.Copy(multiOut, targetStdout)
	}()

	// Target stderr -> channel only
	io.Copy(channel, targetStderr)

	targetSession.Wait()
}

type recorderWriter struct {
	recorder   **asciicast.Recorder
	recorderMu *sync.Mutex
}

func (w *recorderWriter) Write(p []byte) (n int, err error) {
	w.recorderMu.Lock()
	defer w.recorderMu.Unlock()
	if *w.recorder != nil {
		(*w.recorder).Write(p)
	}
	return len(p), nil
}

func validateToken(apiURL, token, clientIP string) (*validateResponse, error) {
	body, _ := json.Marshal(map[string]string{"connection_token": token})
	req, err := http.NewRequest("POST", apiURL+"/api/v1/proxy/validate", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("validate: %s: %s", resp.Status, string(b))
	}
	var out validateResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	return &out, nil
}

func startSession(apiURL, token, clientIP string) (string, error) {
	body, _ := json.Marshal(sessionStartRequest{ConnectionToken: token, ClientIP: clientIP})
	req, err := http.NewRequest("POST", apiURL+"/api/v1/proxy/sessions", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		b, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("start session: %s: %s", resp.Status, string(b))
	}
	var out sessionStartResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return "", err
	}
	return out.SessionID, nil
}

func endSession(apiURL, sessionID string, exitStatus int, replayPath string) {
	body, _ := json.Marshal(map[string]interface{}{
		"session_id":   sessionID,
		"exit_status":  exitStatus,
		"replay_path": replayPath,
	})
	req, _ := http.NewRequest("POST", apiURL+"/api/v1/proxy/sessions/end", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	resp, _ := http.DefaultClient.Do(req)
	if resp != nil {
		resp.Body.Close()
	}
}

func appendCommand(apiURL, sessionID, command, riskLevel string) {
	payload := map[string]string{"session_id": sessionID, "command": command}
	if riskLevel != "" {
		payload["risk_level"] = riskLevel
	}
	body, _ := json.Marshal(payload)
	req, _ := http.NewRequest("POST", apiURL+"/api/v1/proxy/sessions/commands", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	http.DefaultClient.Do(req)
}

func getEnv(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
