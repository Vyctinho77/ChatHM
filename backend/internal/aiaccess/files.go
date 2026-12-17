package aiaccess

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"path"
	"strings"
	"syscall"
	"time"

	"github.com/vyctinho77/chathm/backend/internal/automation"
)

// fileIn: um arquivo para enviar ao cliente junto com a mensagem. Vem por link (o servidor baixa) ou em base64.
type fileIn struct {
	URL        string `json:"url,omitempty" jsonschema:"link https público do arquivo; o servidor baixa (até 30 segundos). Use este OU data_base64"`
	DataBase64 string `json:"data_base64,omitempty" jsonschema:"o conteúdo do arquivo em base64 (sem o prefixo data:), quando você tem o arquivo e não um link"`
	FileName   string `json:"file_name,omitempty" jsonschema:"nome do arquivo que o cliente vê, ex.: boleto-dezembro.pdf (opcional; para PDF, recomendado)"`
}

const fetchTimeout = 30 * time.Second

// resolveFile transforma o arquivo pedido no conteúdo a enviar. O tipo (imagem ou PDF) e as demais regras são conferidos depois,
// no envio, pelo conteúdo: aqui só se busca o arquivo dentro do limite de tamanho.
func (m *MCP) resolveFile(ctx context.Context, f *fileIn) (*automation.AttendFile, error) {
	maxBytes := m.maxFile()
	if maxBytes <= 0 {
		return nil, errors.New("o envio de arquivos não está disponível neste servidor")
	}
	u, b64 := strings.TrimSpace(f.URL), strings.TrimSpace(f.DataBase64)
	switch {
	case u != "" && b64 != "":
		return nil, errors.New("informe o arquivo por url OU por data_base64, não os dois")
	case b64 != "":
		if i := strings.Index(b64, ";base64,"); strings.HasPrefix(b64, "data:") && i > 0 {
			b64 = b64[i+len(";base64,"):]
		}
		b64 = strings.Map(func(r rune) rune {
			if r == '\n' || r == '\r' || r == ' ' || r == '\t' {
				return -1
			}
			return r
		}, b64)
		if int64(base64.StdEncoding.DecodedLen(len(b64))) > maxBytes+3 {
			return nil, fmt.Errorf("o arquivo passa do limite de %d MB", maxBytes>>20)
		}
		data, err := base64.StdEncoding.DecodeString(b64)
		if err != nil {
			if data, err = base64.RawStdEncoding.DecodeString(strings.TrimRight(b64, "=")); err != nil {
				return nil, errors.New("data_base64 não é um base64 válido")
			}
		}
		return &automation.AttendFile{Data: data, FileName: f.FileName}, nil
	case u != "":
		fetch := m.fetch
		if fetch == nil {
			fetch = fetchPublic
		}
		data, name, err := fetch(ctx, u, maxBytes)
		if err != nil {
			return nil, err
		}
		if strings.TrimSpace(f.FileName) != "" {
			name = f.FileName
		}
		return &automation.AttendFile{Data: data, FileName: name}, nil
	}
	return nil, errors.New("o arquivo precisa de url ou data_base64")
}

func (m *MCP) maxFile() int64 {
	if m.maxFileOverride > 0 {
		return m.maxFileOverride
	}
	if m.auto == nil {
		return 0
	}
	return m.auto.MaxAttachment()
}

// fetchPublic baixa um arquivo de um link https público. Contra SSRF: só https, sem proxy, e a conexão só é aberta para
// endereços públicos (conferidos no IP já resolvido, inclusive depois de redirecionamentos).
func fetchPublic(ctx context.Context, raw string, maxBytes int64) ([]byte, string, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil {
		return nil, "", errors.New("url precisa ser um link https público")
	}
	dialer := &net.Dialer{Timeout: 10 * time.Second, Control: publicOnly}
	client := &http.Client{
		Timeout: fetchTimeout,
		Transport: &http.Transport{
			Proxy:                  nil,
			DialContext:            dialer.DialContext,
			TLSHandshakeTimeout:    10 * time.Second,
			ResponseHeaderTimeout:  15 * time.Second,
			MaxResponseHeaderBytes: 64 << 10,
		},
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 3 {
				return errors.New("redirecionamentos demais")
			}
			if req.URL.Scheme != "https" {
				return errors.New("redirecionamento para um link que não é https")
			}
			return nil
		},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, "", errors.New("url inválida")
	}
	req.Header.Set("User-Agent", "ChatHM-MCP/1")
	res, err := client.Do(req)
	if err != nil {
		if errors.Is(err, errPrivateAddr) {
			return nil, "", errors.New("este link aponta para um endereço interno; use um link público")
		}
		return nil, "", errors.New("não foi possível baixar o arquivo do link")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("o link respondeu %d ao baixar o arquivo", res.StatusCode)
	}
	if res.ContentLength > maxBytes {
		return nil, "", fmt.Errorf("o arquivo passa do limite de %d MB", maxBytes>>20)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxBytes+1))
	if err != nil {
		return nil, "", errors.New("não foi possível baixar o arquivo do link")
	}
	if int64(len(data)) > maxBytes {
		return nil, "", fmt.Errorf("o arquivo passa do limite de %d MB", maxBytes>>20)
	}
	return data, fileNameOf(res), nil
}

// fileNameOf: o nome do Content-Disposition ou o fim do caminho do link (o tipo é conferido depois pelo conteúdo).
func fileNameOf(res *http.Response) string {
	if _, params, err := mime.ParseMediaType(res.Header.Get("Content-Disposition")); err == nil && params["filename"] != "" {
		return params["filename"]
	}
	if b := path.Base(res.Request.URL.Path); b != "/" && b != "." {
		return b
	}
	return ""
}

var errPrivateAddr = errors.New("aiaccess: endereço não público")

// publicOnly recusa conexões a endereços de rede interna (loopback, privados, link-local, CGNAT, multicast etc.).
func publicOnly(_, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return errPrivateAddr
	}
	ip, err := netip.ParseAddr(host)
	if err != nil || !isPublic(ip) {
		return errPrivateAddr
	}
	return nil
}

var nonPublic = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"), // CGNAT
	netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("64:ff9b::/96"), // NAT64 (pode levar a um IPv4 interno)
	netip.MustParsePrefix("2002::/16"),    // 6to4
}

func isPublic(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsValid() || ip.IsLoopback() || ip.IsPrivate() || ip.IsUnspecified() || ip.IsLinkLocalUnicast() ||
		ip.IsLinkLocalMulticast() || ip.IsInterfaceLocalMulticast() || ip.IsMulticast() {
		return false
	}
	for _, p := range nonPublic {
		if p.Contains(ip) {
			return false
		}
	}
	return true
}
