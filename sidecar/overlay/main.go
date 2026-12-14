// wyze-core: a trimmed go2rtc build for Wyze Desktop Monitor.
//
// Only the modules the desktop app needs are compiled in: the HTTP/WebSocket
// API, stream registry, MSE/MP4 output, local WebRTC (low latency + two-way
// audio), go2rtc's native Wyze source, and the wyzectl control module.
package main

import (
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
