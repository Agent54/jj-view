// Copyright 2026 Google LLC
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	sessionTokenEnvVar     = "JJ_VIEW_SESSION_TOKEN"
	sessionTokenFileEnvVar = "JJ_VIEW_SESSION_TOKEN_FILE"
	noAuthEnvVar           = "JJ_VIEW_NO_AUTH"
	publicURLEnvVar        = "JJ_VIEW_PUBLIC_URL"
	publicPortEnvVar       = "JJ_VIEW_PUBLIC_PORT"
)

type sessionTokenOptions struct {
	DisableAuth   bool
	ReloadToken   string
	FlagToken     string
	EnvToken      string
	FlagTokenFile string
	EnvTokenFile  string
}

type serverURLOptions struct {
	PublicURL    string
	PublicPort   int
	Host         string
	BoundPort    int
	SessionToken string
	DisableAuth  bool
}

func parseBoolEnv(name, raw string) (bool, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", "0", "false", "no", "off":
		return false, nil
	case "1", "true", "yes", "on":
		return true, nil
	default:
		return false, fmt.Errorf("invalid boolean value %q for %s (expected 1/0, true/false, yes/no, or on/off)", raw, name)
	}
}

func resolveDisableAuth(flagPassed bool, flagValue bool, envValue string) (bool, error) {
	if flagPassed {
		return flagValue, nil
	}
	return parseBoolEnv(noAuthEnvVar, envValue)
}

func parsePublicPortEnv(raw string) (int, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 0, nil
	}
	port, err := strconv.Atoi(trimmed)
	if err != nil || port < 1 || port > 65535 {
		return 0, fmt.Errorf("invalid %s %q: expected port between 1 and 65535", publicPortEnvVar, raw)
	}
	return port, nil
}

func resolveSessionToken(opts sessionTokenOptions) (string, error) {
	if opts.DisableAuth {
		return "", nil
	}
	if tok := strings.TrimSpace(opts.ReloadToken); tok != "" {
		return tok, nil
	}
	if tok := strings.TrimSpace(opts.FlagToken); tok != "" {
		return tok, nil
	}
	if tok := strings.TrimSpace(opts.EnvToken); tok != "" {
		return tok, nil
	}
	tokenFile := strings.TrimSpace(opts.FlagTokenFile)
	if tokenFile == "" {
		tokenFile = strings.TrimSpace(opts.EnvTokenFile)
	}
	if tokenFile != "" {
		return loadOrCreateSessionTokenFile(tokenFile)
	}
	return "", nil
}

func loadOrCreateSessionTokenFile(filePath string) (string, error) {
	absPath, err := filepath.Abs(filePath)
	if err != nil {
		return "", fmt.Errorf("invalid session token file path %q: %w", filePath, err)
	}

	data, err := os.ReadFile(absPath)
	if err == nil {
		if tok := strings.TrimSpace(string(data)); tok != "" {
			return tok, nil
		}
	} else if !os.IsNotExist(err) {
		return "", fmt.Errorf("failed to read session token file %s: %w", absPath, err)
	}

	tokenBytes := make([]byte, 32)
	if _, err := rand.Read(tokenBytes); err != nil {
		return "", fmt.Errorf("failed to generate session token: %w", err)
	}
	token := hex.EncodeToString(tokenBytes)

	dir := filepath.Dir(absPath)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", fmt.Errorf("failed to create directory for session token file %s: %w", absPath, err)
	}

	tmpFile, err := os.CreateTemp(dir, ".session-token-*")
	if err != nil {
		return "", fmt.Errorf("failed to create temp session token file in %s: %w", dir, err)
	}
	tmpPath := tmpFile.Name()
	cleanupTmp := func() {
		_ = os.Remove(tmpPath)
	}

	if err := tmpFile.Chmod(0o600); err != nil {
		_ = tmpFile.Close()
		cleanupTmp()
		return "", fmt.Errorf("failed to set permissions on session token file %s: %w", absPath, err)
	}
	if _, err := tmpFile.WriteString(token + "\n"); err != nil {
		_ = tmpFile.Close()
		cleanupTmp()
		return "", fmt.Errorf("failed to write session token file %s: %w", absPath, err)
	}
	if err := tmpFile.Close(); err != nil {
		cleanupTmp()
		return "", fmt.Errorf("failed to close session token file %s: %w", absPath, err)
	}
	if err := os.Rename(tmpPath, absPath); err != nil {
		cleanupTmp()
		return "", fmt.Errorf("failed to persist session token file %s: %w", absPath, err)
	}

	return token, nil
}

func formatServerURL(opts serverURLOptions) (string, error) {
	if rawPublic := strings.TrimSpace(opts.PublicURL); rawPublic != "" {
		u, err := url.Parse(rawPublic)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return "", fmt.Errorf("invalid public URL %q: expected absolute http:// or https:// URL", rawPublic)
		}
		if u.Path == "" {
			u.Path = "/"
		}
		if !opts.DisableAuth && opts.SessionToken != "" {
			q := u.Query()
			q.Set("token", opts.SessionToken)
			u.RawQuery = q.Encode()
		}
		return u.String(), nil
	}

	displayHost := strings.TrimSpace(opts.Host)
	if displayHost == "" || displayHost == "0.0.0.0" {
		displayHost = "127.0.0.1"
	} else if displayHost == "::" {
		displayHost = "::1"
	}

	displayPort := opts.BoundPort
	if opts.PublicPort > 0 {
		displayPort = opts.PublicPort
	}

	u := &url.URL{
		Scheme: "http",
		Host:   net.JoinHostPort(displayHost, strconv.Itoa(displayPort)),
		Path:   "/",
	}
	if !opts.DisableAuth && opts.SessionToken != "" {
		q := u.Query()
		q.Set("token", opts.SessionToken)
		u.RawQuery = q.Encode()
	}
	return u.String(), nil
}
