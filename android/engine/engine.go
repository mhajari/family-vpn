// Package engine runs Xray inside the Android app.
package engine

import (
	"context"
	"errors"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/core"
	"github.com/xtls/xray-core/infra/conf/serial"
	_ "github.com/xtls/xray-core/main/distro/all"
)

var (
	mu       sync.Mutex
	instance *core.Instance
)

// Start connects using the given config and the phone's VPN interface.
// The caller keeps ownership of tunFd and closes it after Stop.
func Start(config string, tunFd int) error {
	mu.Lock()
	defer mu.Unlock()
	if instance != nil {
		return errors.New("already running")
	}
	for _, key := range []string{"xray.tun.fd", "XRAY_TUN_FD"} {
		if err := os.Setenv(key, strconv.Itoa(tunFd)); err != nil {
			return err
		}
	}
	cfg, err := serial.LoadJSONConfig(strings.NewReader(config))
	if err != nil {
		return err
	}
	x, err := core.New(cfg)
	if err != nil {
		return err
	}
	if err := x.Start(); err != nil {
		x.Close()
		return err
	}
	instance = x
	return nil
}

// Stop disconnects. It is safe to call when nothing is running.
func Stop() {
	mu.Lock()
	defer mu.Unlock()
	if instance != nil {
		instance.Close()
		instance = nil
	}
}

// Register sends this phone's id to the home server over a short connection of its own
// and returns the HTTP status of the answer.
func Register(config string, body string) (int, error) {
	cfg, err := serial.LoadJSONConfig(strings.NewReader(config))
	if err != nil {
		return 0, err
	}
	x, err := core.New(cfg)
	if err != nil {
		return 0, err
	}
	defer x.Close()
	if err := x.Start(); err != nil {
		return 0, err
	}
	resp, err := through(x).Post("http://enroll.internal/enroll", "application/json", strings.NewReader(body))
	if err != nil {
		return 0, err
	}
	resp.Body.Close()
	return resp.StatusCode, nil
}

// through makes a web client whose connections go through x.
func through(x *core.Instance) *http.Client {
	transport := &http.Transport{
		DisableKeepAlives: true,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			dest, err := xnet.ParseDestination("tcp:" + addr)
			if err != nil {
				return nil, err
			}
			return core.Dial(ctx, x, dest)
		},
	}
	return &http.Client{Transport: transport, Timeout: 15 * time.Second}
}

// Check loads a tiny page through the home server and returns the time in milliseconds.
func Check() (int, error) {
	mu.Lock()
	x := instance
	mu.Unlock()
	if x == nil {
		return 0, errors.New("not running")
	}
	begin := time.Now()
	resp, err := through(x).Get("https://www.gstatic.com/generate_204")
	if err != nil {
		return 0, err
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		return 0, errors.New("unexpected answer " + resp.Status)
	}
	return int(time.Since(begin).Milliseconds()), nil
}
