package media

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"os"
	"strings"
	"testing"
)

func TestStickerPreservesTransparentAndAnimatedWebP(t *testing.T) {
	for _, name := range []string{"sticker.webp", "sticker-animated.webp"} {
		t.Run(name, func(t *testing.T) {
			data, err := os.ReadFile("testdata/" + name)
			if err != nil {
				t.Fatal(err)
			}
			s := NewService(1<<20, NewScanner(fakeClamd(t, "stream: OK")))
			p, err := s.ProcessInbound(context.Background(), Sticker, data, "untrusted.txt", "text/plain")
			if err != nil || p.MimeType != "image/webp" || p.Width != 128 || p.Height != 128 || p.ScanStatus != "clean" || !bytes.Equal(p.Data, data) {
				t.Fatalf("sticker changed or rejected: %v %+v", err, p)
			}
			if _, err := NewService(int64(len(data)-1), nil).ProcessInbound(context.Background(), Sticker, data, "sticker.webp", ""); err == nil {
				t.Fatal("oversized sticker accepted")
			}
			if _, err := NewService(1<<20, NewScanner(fakeClamd(t, "stream: Eicar-Test-Signature FOUND"))).ProcessInbound(context.Background(), Sticker, data, "sticker.webp", ""); err == nil {
				t.Fatal("scanner bypassed")
			}
		})
	}
	for _, data := range [][]byte{[]byte("<svg onload='alert(1)'/>"), []byte("RIFF0000WEBPVP8X")} {
		if _, err := NewService(1<<20, nil).ProcessInbound(context.Background(), Sticker, data, "sticker.webp", "image/webp"); err == nil {
			t.Fatal("invalid sticker accepted")
		}
	}
}

func TestCleanFileName(t *testing.T) {
	for in, want := range map[string]string{
		"../../etc/passwd":    "passwd",
		`C:\Users\x\nota.pdf`: "nota.pdf",
		"a\x00b\nc.pdf":       "abc.pdf",
		"":                    "arquivo",
		"..":                  "arquivo",
	} {
		if got := CleanFileName(in); got != want {
			t.Errorf("CleanFileName(%q) = %q, queria %q", in, got, want)
		}
	}
	if got := CleanFileName(strings.Repeat("a", 300) + ".pdf"); len([]rune(got)) > 120 || !strings.HasSuffix(got, ".pdf") {
		t.Errorf("nome longo: %d %q", len(got), got[len(got)-6:])
	}
}

// clamd falso: responde ao INSTREAM com a resposta pedida.
func fakeClamd(t *testing.T, reply string) string {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go func() {
				defer c.Close()
				cmd := make([]byte, 10)
				_, _ = io.ReadFull(c, cmd)
				for {
					var n [4]byte
					if _, err := io.ReadFull(c, n[:]); err != nil {
						return
					}
					sz := binary.BigEndian.Uint32(n[:])
					if sz == 0 {
						break
					}
					_, _ = io.CopyN(io.Discard, c, int64(sz))
				}
				_, _ = c.Write([]byte(reply + "\x00"))
			}()
		}
	}()
	return l.Addr().String()
}

func TestScanner(t *testing.T) {
	ctx := context.Background()
	data := make([]byte, 200_000)
	if err := NewScanner(fakeClamd(t, "stream: OK")).Scan(ctx, data); err != nil {
		t.Fatalf("limpo: %v", err)
	}
	var rej *RejectError
	if err := NewScanner(fakeClamd(t, "stream: Eicar-Test-Signature FOUND")).Scan(ctx, data); !errors.As(err, &rej) {
		t.Fatalf("infectado deveria ser recusado: %v", err)
	}
	// Falha fechada: antivírus fora do ar não deixa passar.
	if err := NewScanner("127.0.0.1:1").Scan(ctx, data); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("antivírus inacessível: %v", err)
	}
}

func TestProcessRunsScanner(t *testing.T) {
	s := NewService(1<<20, NewScanner(fakeClamd(t, "stream: Win.Test.EICAR FOUND")))
	var rej *RejectError
	if _, err := s.Process(context.Background(), Document, []byte("%PDF-1.4"), "a.pdf", false); !errors.As(err, &rej) {
		t.Fatalf("esperava bloqueio: %v", err)
	}
	s = NewService(1<<20, NewScanner(fakeClamd(t, "stream: OK")))
	p, err := s.Process(context.Background(), Document, []byte("%PDF-1.4"), "a.pdf", false)
	if err != nil || p.ScanStatus != "clean" {
		t.Fatalf("%v %+v", err, p.ScanStatus)
	}
}

// Word e Excel são ZIPs por dentro: o tipo tem de vir da extensão, senão o contato recebe um "arquivo zip".
func TestDocumentMimeFromExtension(t *testing.T) {
	var zipped bytes.Buffer
	zw := zip.NewWriter(&zipped)
	f, _ := zw.Create("[Content_Types].xml")
	_, _ = f.Write([]byte("<Types/>"))
	_ = zw.Close()
	pfx := append([]byte{0x30, 0x82, 0x0a, 0x1c, 0x02, 0x01, 0x03}, bytes.Repeat([]byte{0x9a}, 64)...) // DER qualquer

	cases := []struct {
		name, want string
		data       []byte
	}{
		{"relatorio.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", zipped.Bytes()},
		{"BALANCO.XLSX", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", zipped.Bytes()},
		{"slides.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation", zipped.Bytes()},
		{"planilha.ods", "application/vnd.oasis.opendocument.spreadsheet", zipped.Bytes()},
		{"pacote.zip", "application/zip", zipped.Bytes()},
		{"semextensao", "application/zip", zipped.Bytes()},
		{"empresa.pfx", "application/x-pkcs12", pfx},
		{"empresa.P12", "application/x-pkcs12", pfx},
		{"cadeia.cer", "application/x-x509-ca-cert", pfx},
		{"guia.pdf", "application/pdf", []byte("%PDF-1.4 x")},
		// Nota fiscal eletrônica: com ou sem a declaração <?xml, o tipo é sempre application/xml.
		{"35240512345678000199550010000012341000012345-procNFe.xml", "application/xml", []byte(`<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe/></nfeProc>`)},
		{"nota.xml", "application/xml", []byte(`<nfeProc><NFe/></nfeProc>`)},
	}
	s := NewService(1<<20, nil)
	for _, c := range cases {
		out, err := s.Process(context.Background(), Document, c.data, c.name, false)
		if err != nil || out.MimeType != c.want {
			t.Errorf("envio %s: %q (%v), esperava %q", c.name, out.MimeType, err, c.want)
		}
		in, err := s.ProcessInbound(context.Background(), Document, c.data, c.name, "")
		if err != nil || in.MimeType != c.want {
			t.Errorf("recebido %s: %q (%v), esperava %q", c.name, in.MimeType, err, c.want)
		}
	}
}

func TestImageOrPDF(t *testing.T) {
	if k, n, ok := ImageOrPDF([]byte("%PDF-1.4 x"), ""); !ok || k != Document || n != "documento.pdf" {
		t.Fatalf("pdf sem nome: %v %q %v", k, n, ok)
	}
	if k, n, ok := ImageOrPDF([]byte("%PDF-1.4 x"), "guia.PDF"); !ok || k != Document || n != "guia.PDF" {
		t.Fatalf("pdf com nome: %v %q %v", k, n, ok)
	}
	if k, _, ok := ImageOrPDF([]byte("\x89PNG\r\n\x1a\n0000"), "a.png"); !ok || k != Image {
		t.Fatalf("png: %v %v", k, ok)
	}
	if _, _, ok := ImageOrPDF([]byte("texto"), "a.pdf"); ok {
		t.Fatal("texto com nome .pdf não é PDF")
	}
}
