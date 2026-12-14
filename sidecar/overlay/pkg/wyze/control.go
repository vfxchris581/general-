// Wyze Desktop Monitor — control extensions for go2rtc's Wyze (TUTK) client.
//
// This file is copied into go2rtc's pkg/wyze package at build time (see
// sidecar/build.mjs). It only ADDS functions; it does not change any existing
// go2rtc behaviour. Command codes and payload layouts follow the community
// documentation of the Wyze "HL" IOCtrl protocol (docker-wyze-bridge,
// tutk_protocol.py) and must be validated against real cameras.

package wyze

import (
	"encoding/binary"
	"errors"
	"fmt"
	"time"

	"github.com/AlexxIT/go2rtc/pkg/tutk"
)

// Wyze K-commands used by the desktop app. Replies are always cmd+1.
const (
	KCmdGetNightVision    uint16 = 10040
	KCmdSetNightVision    uint16 = 10042
	KCmdGetMotionAlarm    uint16 = 10200
	KCmdSetMotionAlarm    uint16 = 10202
	KCmdRotateByAction    uint16 = 11002
	KCmdResetRotation     uint16 = 11004
	KCmdGetPTZPosition    uint16 = 11006
	KCmdGetCruise         uint16 = 11014
	KCmdSetCruise         uint16 = 11016
	KCmdSetPTZPosition    uint16 = 11018
	KCmdGetMotionTracking uint16 = 11020
	KCmdSetMotionTracking uint16 = 11022
)

// Pan/tilt directions for KCmdRotateByAction.
const (
	PanStop  byte = 0
	PanLeft  byte = 1
	PanRight byte = 2
	TiltStop byte = 0
	TiltUp   byte = 1
	TiltDown byte = 2
)

// BuildHL frames a Wyze "HL" IOCtrl message (protocol version 5):
// "HL" | version | reserved | cmd (u16 LE) | payload length (u16 LE) | 8 reserved | payload.
func BuildHL(cmd uint16, payload []byte) []byte {
	b := make([]byte, 16+len(payload))
	copy(b, "HL")
	b[2] = 5
	binary.LittleEndian.PutUint16(b[4:], cmd)
	binary.LittleEndian.PutUint16(b[6:], uint16(len(payload)))
	copy(b[16:], payload)
	return b
}

// EncodeRotateByAction builds the K11002 payload. pan: 0 stop, 1 left, 2 right.
// tilt: 0 stop, 1 up, 2 down. speed: 1..9 (5 is the Wyze app default).
func EncodeRotateByAction(pan, tilt, speed byte) ([]byte, error) {
	if pan > 2 || tilt > 2 {
		return nil, fmt.Errorf("wyze: invalid direction pan=%d tilt=%d", pan, tilt)
	}
	if speed < 1 || speed > 9 {
		speed = 5
	}
	return []byte{pan, tilt, speed}, nil
}

// EncodeSetPTZPosition builds the K11018 payload: u32 time | u8 vertical | u16 horizontal.
// vertical is 0..40 degrees, horizontal is 0..350 degrees.
func EncodeSetPTZPosition(vertical, horizontal int, now time.Time) ([]byte, error) {
	if vertical < 0 || vertical > 40 || horizontal < 0 || horizontal > 350 {
		return nil, fmt.Errorf("wyze: PTZ position out of range v=%d h=%d", vertical, horizontal)
	}
	b := make([]byte, 7)
	binary.LittleEndian.PutUint32(b, uint32(now.UnixMilli()%1_000_000_000))
	b[4] = byte(vertical)
	binary.LittleEndian.PutUint16(b[5:], uint16(horizontal))
	return b, nil
}

// EncodeGetPTZPosition builds the K11006 payload (u32 unix time).
func EncodeGetPTZPosition(now time.Time) []byte {
	b := make([]byte, 4)
	binary.LittleEndian.PutUint32(b, uint32(now.Unix()))
	return b
}

// DecodePTZPosition parses a K11007 reply: u32 | u8 vertical | u16 horizontal.
func DecodePTZPosition(payload []byte) (vertical, horizontal int, err error) {
	if len(payload) < 7 {
		return 0, 0, fmt.Errorf("wyze: PTZ reply too short (%d bytes)", len(payload))
	}
	return int(payload[4]), int(binary.LittleEndian.Uint16(payload[5:])), nil
}

// EncodeToggle builds the one-byte payload used by on/off settings (1 = on, 2 = off).
func EncodeToggle(on bool) []byte {
	if on {
		return []byte{1}
	}
	return []byte{2}
}

// EncodeNightVision builds the K10042 payload: 1 on, 2 off, 3 auto.
func EncodeNightVision(mode byte) ([]byte, error) {
	if mode < 1 || mode > 3 {
		return nil, fmt.Errorf("wyze: invalid night vision mode %d", mode)
	}
	return []byte{mode}, nil
}

// EncodeMotionAlarm builds the K10202 payload: value (1 on, 2 off) followed by a zero byte.
func EncodeMotionAlarm(on bool) []byte {
	return append(EncodeToggle(on), 0)
}

// Command sends a K-command and waits for its reply (cmd+1). It returns the reply payload.
func (c *Client) Command(cmd uint16, payload []byte, timeout time.Duration) ([]byte, error) {
	if c.conn == nil || c.IsClosed() {
		return nil, errors.New("wyze: control session is closed")
	}
	data, err := c.conn.WriteAndWaitIOCtrl(BuildHL(cmd, payload), c.matchHL(cmd+1), timeout)
	if err != nil {
		return nil, fmt.Errorf("wyze: K%d: %w", cmd, err)
	}
	_, body, ok := tutk.ParseHL(c.extractHL(data))
	if !ok {
		return nil, fmt.Errorf("wyze: K%d: malformed reply", cmd)
	}
	return body, nil
}

// IsClosed reports whether Close has been called on the client.
func (c *Client) IsClosed() bool {
	c.closeMu.Lock()
	defer c.closeMu.Unlock()
	return c.closed
}

// Model returns the camera product model passed in the stream URL.
func (c *Client) Model() string {
	return c.model
}
