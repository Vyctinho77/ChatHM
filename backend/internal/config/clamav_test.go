package config

import "testing"

func TestClamAVAddr(t *testing.T) {
	cases := []struct{ env, v, want string }{
		{"production", "", "clamav:3310"},
		{"production", "off", ""},
		{"production", "av:3310", "av:3310"},
		{"development", "", ""},
		{"staging", "", ""},
	}
	for _, c := range cases {
		if got := clamAVAddr(c.env, c.v); got != c.want {
			t.Errorf("clamAVAddr(%q,%q) = %q, quer %q", c.env, c.v, got, c.want)
		}
	}
}
