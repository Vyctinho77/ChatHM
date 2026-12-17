# Métricas e alertas

Custo zero: nada novo no servidor, só duas rotas no próprio app e um monitor de uptime gratuito.

| Rota | Acesso | Para quê |
|---|---|---|
| `GET /readyz` | público | o app e o banco respondem (já existia) |
| `GET /alertz` | público, só nomes de problemas | `200 {"status":"ok"}` ou `503 {"status":"alert","problems":[…]}` |
| `GET /metrics` | `Authorization: Bearer $METRICS_TOKEN`; **404 se `METRICS_TOKEN` estiver vazio** | números no formato Prometheus (`chathm_*`) |

## O que dispara `/alertz`

| Problema | Quando |
|---|---|
| `database_down` | o banco não responde em 3 s |
| `whatsapp_disconnected` | o WhatsApp já foi pareado e não está conectado (um QR ainda pendente não conta) |
| `automation_queue_stuck` | há envio automático aprovado com horário vencido há mais de 30 min |
| `ai_webhook_queue_stuck` | há entrega de webhook de IA pendente vencida há mais de 30 min |
| `send_errors` | 3 ou mais mensagens (ou envios automáticos) falharam nos últimos 30 min |
| `antivirus_down` | o clamd (`CLAMAV_ADDR`) não responde ao PING: com ele fora do ar todo anexo enviado ou recebido é recusado |
| `media_errors` | 3 ou mais mídias recebidas não puderam ser guardadas nos últimos 30 min (antivírus, disco); elas voltam para a fila de nova tentativa |
| `metrics_query_failed` | alguma consulta do próprio alerta falhou |

Limiares em `backend/internal/ops/ops.go` (`QueueStuckAfter`, `SendFailWindow`, `SendFailThreshold`). Pausar a automação
ou ficar fora da janela de horário **pode** deixar envios aprovados vencidos e disparar `automation_queue_stuck`; é
intencional (a fila parada precisa de olho humano), mas se incomodar, aumente `QueueStuckAfter`.

## Ligar o alerta (uma vez, grátis)

Use um monitor externo gratuito (ex.: UptimeRobot, plano Free, checagem de 5 min; ou Better Stack/Healthchecks).
Ele precisa estar **fora** da VPS, senão não avisa quando a VPS cai.

1. Crie um monitor HTTP(s) em `https://<domínio>/alertz`, intervalo de 5 min, alerta por e-mail (e celular, se o app do monitor tiver).
2. Crie um segundo, em `https://<domínio>/readyz`, para pegar o app fora do ar (quando o app cai, `/alertz` também falha, mas é bom ter os dois).
3. Para o backup de anexos, ponha a URL de heartbeat do monitor em `HEARTBEAT_URL` do projeto `chathm-anexos-backup`
   (o script já avisa `/fail` quando a cópia falha; veja [`backup.md`](backup.md)).

O monitor só enxerga o que o `/alertz` expõe (nomes dos problemas), nunca dado de cliente.

## `/metrics` (opcional)

Defina `METRICS_TOKEN` (um segredo longo) no projeto Docker do app e reinicie. Teste:

```bash
curl -s -H "Authorization: Bearer $METRICS_TOKEN" https://<domínio>/metrics
```

Séries: `chathm_database_up`, `chathm_whatsapp_connected`, `chathm_automation_queue_approved|overdue|oldest_overdue_seconds`,
`chathm_ai_webhook_pending|overdue|oldest_overdue_seconds`, `chathm_messages_failed_30m`, `chathm_automation_failed_30m`,
`chathm_db_pool_acquired|idle|max`, `chathm_goroutines`, `chathm_uptime_seconds`, `chathm_alerts_firing`.
Para gráficos grátis, o Grafana Cloud Free raspa isso com o Grafana Alloy; só vale a pena se a equipe for olhar os gráficos.

## Limites

- Sem rastreamento de erro (stack traces); os logs estruturados do container continuam a fonte (`docker logs`).
- Os números são fotos do momento, sem histórico, a menos que um coletor raspe `/metrics`.
- O monitor avisa que **algo** está errado; o diagnóstico é nos logs e na tela Automação.
