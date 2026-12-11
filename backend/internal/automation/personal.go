package automation

import (
	"regexp"
	"strings"
)

// Dado pessoal sensível de pessoa física (P1) num texto que a IA quer ENVIAR. A IA nunca recebe esses dados do ChatHM (o filtro de
// saída os oculta), então o que aparece aqui foi digitado por ela ou copiado de outro lugar: a parede `dado_pessoal` recusa o envio,
// para qualquer token, com ou sem raia. CNPJ, telefone e e-mail não são P1.
var (
	reP1CPFFmt   = regexp.MustCompile(`\b\d{3}\.\d{3}\.\d{3}-\d{2}\b`)
	reP1CPFWord  = regexp.MustCompile(`(?i)\bcpf\b(?:\s+(?:é|e))?\s*(?:n[ºo°.]|:|-)?\s*(\d[\d.\-\s]{8,16}\d)`)
	reP1Digits11 = regexp.MustCompile(`\b\d{11}\b`)
	reP1KeyDoc   = regexp.MustCompile(`(?i)\b(rg|cnh|pis|pasep|nis|nit|t[ií]tulo de eleitor|passaporte|identidade)\b\s*(?:n[ºo°.]|:|-)?\s*[A-Z0-9][A-Z0-9.\-/]{5,20}`)
	reP1Birth    = regexp.MustCompile(`(?i)\b(nascimento|nasc\.?|nascido em|nascida em)\s*[:\-]?\s*\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}`)
)

// ValidCPF confere os dois dígitos verificadores (11 dígitos, sem todos iguais).
func ValidCPF(d string) bool {
	if len(d) != 11 {
		return false
	}
	same := true
	for i := 1; i < 11; i++ {
		if d[i] != d[0] {
			same = false
		}
	}
	if same {
		return false
	}
	for n := 9; n <= 10; n++ {
		sum := 0
		for i := 0; i < n; i++ {
			if d[i] < '0' || d[i] > '9' {
				return false
			}
			sum += int(d[i]-'0') * (n + 1 - i)
		}
		if int(d[n]-'0') != (sum*10)%11%10 {
			return false
		}
	}
	return true
}

// PersonalData diz se o texto traz dado sensível de pessoa física (CPF, RG, CNH, PIS, título, passaporte, nascimento).
func PersonalData(text string) bool {
	if reP1CPFFmt.MatchString(text) || reP1KeyDoc.MatchString(text) || reP1Birth.MatchString(text) {
		return true
	}
	if m := reP1CPFWord.FindStringSubmatch(text); m != nil && len(onlyDigitsStr(m[1])) == 11 {
		return true
	}
	for _, x := range reP1Digits11.FindAllString(text, -1) {
		if ValidCPF(x) {
			return true
		}
	}
	return false
}

func onlyDigitsStr(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func personalRefusal() *Refusal {
	return refuse("dado_pessoal", "A mensagem traz dado pessoal sensível de pessoa física (CPF, RG, CNH, data de nascimento...). A IA não envia nem pede esse tipo de dado: tire-o do texto, ou use request_human se a pessoa precisar tratar disso.")
}
