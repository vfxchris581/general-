// wyze-core: a trimmed go2rtc build for Wyze Desktop Monitor.
//
// Only the modules the desktop app needs are compiled in: the HTTP/WebSocket
// API, stream registry, MSE/MP4 output, local WebRTC (low latency + two-way
// audio), go2rtc's native Wyze source, and the wyzectl control module.
package main

import (
	"io"
	"os"

	"github.com/AlexxIT/go2rtc/internal/api"
	"github.com/AlexxIT/go2rtc/internal/api/ws"
	"github.com/AlexxIT/go2rtc/internal/app"
	"github.com/AlexxIT/go2rtc/internal/mp4"
	"github.com/AlexxIT/go2rtc/internal/streams"
	"github.com/AlexxIT/go2rtc/internal/webrtc"
	"github.com/AlexxIT/go2rtc/internal/wyze"
	"github.com/AlexxIT/go2rtc/internal/wyzectl"
	"github.com/AlexxIT/go2rtc/pkg/shell"
)

func main() {
	app.Version = "1.10.0-wyzecore"

	// When launched by the desktop app, stdin is a pipe from the parent process.
	// If the app exits or crashes the pipe closes, and the engine exits with it,
	// so camera sessions are never left running in the background.
	if os.Getenv("WYZE_CORE_EXIT_WITH_PARENT") == "1" {
		go func() {
			_, _ = io.Copy(io.Discard, os.Stdin)
			os.Exit(0)
		}()
	}

	app.Init()     // config and logs
	api.Init()     // HTTP API (must come before other modules)
	ws.Init()      // WebSocket API
	streams.Init() // stream registry
	webrtc.Init()  // WebRTC server (bound to loopback by the desktop app)
	mp4.Init()     // MSE over WebSocket + MP4 recording endpoint
	wyze.Init()    // native Wyze P2P source (wyze://)
	wyzectl.Init() // PTZ / camera settings + in-memory stream registration

	shell.RunUntilSignal()
}
