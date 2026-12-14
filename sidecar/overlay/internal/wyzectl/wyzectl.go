// Package wyzectl adds the HTTP endpoints the Wyze Desktop Monitor app needs on
// top of go2rtc. Every endpoint sits behind go2rtc's API authentication.
//
//	POST   /api/wyzectl/streams   form: name, src   create or replace an in-memory stream
//	DELETE /api/wyzectl/streams   query: name       remove a stream
//	POST   /api/wyzectl/command   form: name, action, [pan, tilt, speed, vertical, horizontal, value]
//
// Streams registered here are never written to a config file, so camera keys
// (the "enr" value in wyze:// URLs) stay in memory only.
package wyzectl

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/AlexxIT/go2rtc/internal/api"
	"github.com/AlexxIT/go2rtc/internal/app"
	"github.com/AlexxIT/go2rtc/internal/streams"
	"github.com/AlexxIT/go2rtc/pkg/wyze"
	"github.com/rs/zerolog"
)

const (
	commandTimeout = 4 * time.Second
	sessionIdle    = 20 * time.Second
)

type session struct {
	mu       sync.Mutex
	client   *wyze.Client
	lastUsed time.Time
}

var (
	log      zerolog.Logger
	mu       sync.Mutex
	sources  = map[string]string{}   // stream name -> wyze:// URL
	sessions = map[string]*session{} // stream name -> control session
)

func Init() {
	log = app.GetLogger("wyzectl")
	api.HandleFunc("api/wyzectl/streams", apiStreams)
	api.HandleFunc("api/wyzectl/command", apiCommand)
	go reaper()
}

func apiStreams(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodPost:
		if err := r.ParseForm(); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		name, src := r.Form.Get("name"), r.Form.Get("src")
		if name == "" || src == "" {
			http.Error(w, "name and src required", http.StatusBadRequest)
			return
		}
		if !strings.HasPrefix(src, "wyze://") {
			http.Error(w, "only wyze:// sources are accepted", http.StatusBadRequest)
			return
		}
		streams.Delete(name)
		if _, err := streams.New(name, src); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		mu.Lock()
		sources[name] = src
		mu.Unlock()
		closeSession(name)
		api.ResponseJSON(w, map[string]any{"ok": true})

	case http.MethodDelete:
		name := r.URL.Query().Get("name")
		streams.Delete(name)
		mu.Lock()
		delete(sources, name)
		mu.Unlock()
		closeSession(name)
		api.ResponseJSON(w, map[string]any{"ok": true})

	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

func apiCommand(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if err := r.ParseForm(); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	name, action := r.Form.Get("name"), r.Form.Get("action")

	cmd, payload, err := buildCommand(action, r.Form)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	reply, err := run(name, cmd, payload)
	if err != nil {
		log.Warn().Str("stream", name).Str("action", action).Err(err).Msg("[wyzectl] command failed")
		api.ResponseJSON(w, map[string]any{"ok": false, "error": err.Error()})
		return
	}

	api.ResponseJSON(w, map[string]any{"ok": true, "result": decodeReply(action, reply)})
}

func formInt(form map[string][]string, key string, def int) int {
	if v, ok := form[key]; ok && len(v) > 0 {
		if n, err := strconv.Atoi(v[0]); err == nil {
			return n
		}
	}
	return def
}

func buildCommand(action string, form map[string][]string) (uint16, []byte, error) {
	switch action {
	case "ptz_move":
		p, err := wyze.EncodeRotateByAction(byte(formInt(form, "pan", 0)), byte(formInt(form, "tilt", 0)), byte(formInt(form, "speed", 5)))
		return wyze.KCmdRotateByAction, p, err
	case "ptz_reset":
		return wyze.KCmdResetRotation, []byte{3}, nil
	case "ptz_goto":
		p, err := wyze.EncodeSetPTZPosition(formInt(form, "vertical", -1), formInt(form, "horizontal", -1), time.Now())
		return wyze.KCmdSetPTZPosition, p, err
	case "ptz_position":
		return wyze.KCmdGetPTZPosition, wyze.EncodeGetPTZPosition(time.Now()), nil
	case "night_vision_get":
		return wyze.KCmdGetNightVision, nil, nil
	case "night_vision_set":
		p, err := wyze.EncodeNightVision(byte(formInt(form, "value", 0)))
		return wyze.KCmdSetNightVision, p, err
	case "motion_alarm_get":
		return wyze.KCmdGetMotionAlarm, nil, nil
	case "motion_alarm_set":
		return wyze.KCmdSetMotionAlarm, wyze.EncodeMotionAlarm(formInt(form, "value", 0) == 1), nil
	case "motion_tracking_get":
		return wyze.KCmdGetMotionTracking, nil, nil
	case "motion_tracking_set":
		return wyze.KCmdSetMotionTracking, wyze.EncodeToggle(formInt(form, "value", 0) == 1), nil
	case "cruise_get":
		return wyze.KCmdGetCruise, nil, nil
	case "cruise_set":
		return wyze.KCmdSetCruise, wyze.EncodeToggle(formInt(form, "value", 0) == 1), nil
	}
	return 0, nil, errors.New("unknown action: " + action)
}

func decodeReply(action string, reply []byte) any {
	switch action {
	case "ptz_position":
		v, h, err := wyze.DecodePTZPosition(reply)
		if err != nil {
			return nil
		}
		return map[string]int{"vertical": v, "horizontal": h}
	case "night_vision_get", "motion_tracking_get", "cruise_get":
		if len(reply) > 0 {
			return int(reply[0])
		}
	case "motion_alarm_get":
		if len(reply) > 1 {
			return map[string]int{"enabled": int(reply[0]), "sensitivity": int(reply[1])}
		} else if len(reply) > 0 {
			return map[string]int{"enabled": int(reply[0])}
		}
	}
	return nil
}

// run executes one command on the camera's control session, reconnecting once on failure.
func run(name string, cmd uint16, payload []byte) ([]byte, error) {
	for attempt := 0; attempt < 2; attempt++ {
		s, err := getSession(name)
		if err != nil {
			return nil, err
		}
		s.mu.Lock()
		reply, err := s.client.Command(cmd, payload, commandTimeout)
		s.lastUsed = time.Now()
		s.mu.Unlock()
		if err == nil {
			return reply, nil
		}
		closeSession(name)
		if attempt == 1 {
			return nil, err
		}
	}
	return nil, errors.New("unreachable")
}

func getSession(name string) (*session, error) {
	mu.Lock()
	src, ok := sources[name]
	s := sessions[name]
	mu.Unlock()
	if !ok {
		return nil, errors.New("unknown camera stream: " + name)
	}
	if s != nil && !s.client.IsClosed() {
		return s, nil
	}

	// Control-only session: authenticates but never enables media channels.
	client, err := wyze.Dial(src)
	if err != nil {
		return nil, err
	}
	s = &session{client: client, lastUsed: time.Now()}

	mu.Lock()
	if old := sessions[name]; old != nil {
		_ = old.client.Close()
	}
	sessions[name] = s
	mu.Unlock()
	return s, nil
}

func closeSession(name string) {
	mu.Lock()
	s := sessions[name]
	delete(sessions, name)
	mu.Unlock()
	if s != nil {
		_ = s.client.Close()
	}
}

func reaper() {
	for range time.Tick(5 * time.Second) {
		var idle []string
		mu.Lock()
		for name, s := range sessions {
			if s.mu.TryLock() {
				if time.Since(s.lastUsed) > sessionIdle {
					idle = append(idle, name)
				}
				s.mu.Unlock()
			}
		}
		mu.Unlock()
		for _, name := range idle {
			closeSession(name)
		}
	}
}
