package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"os"
	"path/filepath"

	"golang.org/x/crypto/ssh"
)

const defaultHostKeyName = "host_key"

func loadOrCreateHostKey(dir string) (ssh.Signer, error) {
	path := filepath.Join(dir, defaultHostKeyName)
	data, err := os.ReadFile(path)
	if err == nil {
		block, _ := pem.Decode(data)
		if block != nil {
			key, err := x509.ParsePKCS8PrivateKey(block.Bytes)
			if err == nil {
				if priv, ok := key.(ed25519.PrivateKey); ok {
					signer, err := ssh.NewSignerFromKey(priv)
					if err == nil {
						return signer, nil
					}
				}
			}
		}
	}
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	signer, err := ssh.NewSignerFromKey(priv)
	if err != nil {
		return nil, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(priv)
	if err != nil {
		return signer, nil
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return signer, nil
	}
	if f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0600); err == nil {
		_ = pem.Encode(f, &pem.Block{Type: "PRIVATE KEY", Bytes: der})
		f.Close()
	}
	return signer, nil
}

func generateHostKey() (ssh.Signer, error) {
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	return ssh.NewSignerFromKey(priv)
}
