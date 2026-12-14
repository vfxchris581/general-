package wyze

import (
	"bytes"
	"testing"
	"time"
)

func TestBuildHL(t *testing.T) {
	got := BuildHL(KCmdRotateByAction, []byte{1, 0, 5})
	want := []byte{'H', 'L', 5, 0, 0xFA, 0x2A, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 5}
	if !bytes.Equal(got, want) {
		t.Fatalf("BuildHL = %v, want %v", got, want)
	}
}

func TestEncodeRotateByAction(t *testing.T) {
	b, err := EncodeRotateByAction(PanRight, TiltStop, 0)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(b, []byte{2, 0, 5}) {
		t.Fatalf("got %v", b)
	}
	if _, err := EncodeRotateByAction(3, 0, 5); err == nil {
		t.Fatal("expected error for invalid pan")
	}
}

func TestPTZPositionRoundTrip(t *testing.T) {
	now := time.UnixMilli(1_700_000_123_456)
	b, err := EncodeSetPTZPosition(20, 300, now)
	if err != nil {
		t.Fatal(err)
	}
	v, h, err := DecodePTZPosition(b)
	if err != nil || v != 20 || h != 300 {
		t.Fatalf("round trip got v=%d h=%d err=%v", v, h, err)
	}
	if _, err := EncodeSetPTZPosition(41, 0, now); err == nil {
		t.Fatal("expected range error")
	}
	if _, _, err := DecodePTZPosition([]byte{1, 2}); err == nil {
		t.Fatal("expected short reply error")
	}
}

func TestToggleAndNightVision(t *testing.T) {
	if !bytes.Equal(EncodeToggle(true), []byte{1}) || !bytes.Equal(EncodeToggle(false), []byte{2}) {
		t.Fatal("toggle encoding")
	}
	if !bytes.Equal(EncodeMotionAlarm(true), []byte{1, 0}) {
		t.Fatal("motion alarm encoding")
	}
	if _, err := EncodeNightVision(4); err == nil {
		t.Fatal("expected invalid night vision error")
	}
}
