package asciicast

import (
	"encoding/json"
	"os"
	"sync"
	"time"
)

// Recorder writes Asciicast v2 format (.cast) for session replay.
// Format: first line is header JSON, then lines of [time_delta, "o"|"i", "data"].
type Recorder struct {
	f       *os.File
	start   time.Time
	last    time.Duration
	mu      sync.Mutex
	written bool
}

type castHeader struct {
	Version   int    `json:"version"`
	Width     int    `json:"width"`
	Height    int    `json:"height"`
	Timestamp int64  `json:"timestamp,omitempty"`
	Title     string `json:"title,omitempty"`
}

func NewRecorder(path string) (*Recorder, error) {
	f, err := os.Create(path)
	if err != nil {
		return nil, err
	}
	h := castHeader{Version: 2, Width: 80, Height: 24, Timestamp: time.Now().Unix()}
	b, _ := json.Marshal(h)
	if _, err := f.Write(append(b, '\n')); err != nil {
		f.Close()
		return nil, err
	}
	return &Recorder{f: f, start: time.Now()}, nil
}

func (r *Recorder) Write(p []byte) (n int, err error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Since(r.start)
	delta := now - r.last
	r.last = now
	// Asciicast event: [delta, "o", "data"]
	line := []interface{}{float64(delta.Milliseconds()) / 1000.0, "o", string(p)}
	b, _ := json.Marshal(line)
	b = append(b, '\n')
	_, err = r.f.Write(b)
	r.written = true
	return len(p), err
}

func (r *Recorder) Close() error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.f == nil {
		return nil
	}
	err := r.f.Close()
	r.f = nil
	return err
}
