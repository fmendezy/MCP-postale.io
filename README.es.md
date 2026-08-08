# MCP-postale.io

**Servidor MCP para la API de correo de [postale.io](https://postale.io).**

Administra tu cuenta de postale.io desde cualquier agente de IA compatible con MCP — Claude Code, Claude Desktop, OpenAI Codex, Cursor, Windsurf y más. Cobertura completa de la [API oficial](https://postale.io/api/doc): dominios, registros DNS/DKIM, branding white-label, casillas de correo, filtros Sieve, cuotas, alias y logs de correo/autenticación.

> English documentation: [README.md](README.md) · Guía de instalación para agentes IA: [llms-install.md](llms-install.md) · Referencia completa de herramientas: [docs/TOOLS.md](docs/TOOLS.md)

## Características

- **31 herramientas** que cubren los 39 endpoints de la API v1 de postale.io
- **Dominios** — listar, crear (verificación por MX o TXT), actualizar límites/catch-all/reenvío, eliminar
- **DNS** — registros sugeridos MX, SPF, DKIM, DMARC, TXT de verificación, autoconfig/autodiscover, incluyendo los valores encontrados actualmente para verificar tu configuración
- **DKIM** — inspeccionar, generar, instalar (con tus propias llaves) y eliminar pares de llaves
- **Branding** — white-label de webmail/admin: logos, favicon, URL de soporte, colores, CSS personalizado
- **Casillas** — CRUD completo, scripts de filtrado Sieve, cuotas de almacenamiento, roles de administrador
- **Alias** — CRUD completo con múltiples destinos de redirección
- **Logs** — logs diarios de correo con transcripciones SMTP/LMTP crudas, y logs de autenticación para auditoría de seguridad
- **Seguridad** — las operaciones destructivas (eliminar dominios, casillas, alias, llaves DKIM) exigen un argumento explícito `confirm: true`, de modo que un agente nunca puede borrar datos por accidente

## Requisitos

- Node.js ≥ 18
- Una cuenta de postale.io con un plan que incluya acceso a la API
- Tu API key: panel de administración de postale.io → **Account → API**

## Instalación

### Instalación rápida (recomendada)

El paquete está publicado en npm como [`postale-mcp`](https://www.npmjs.com/package/postale-mcp) — no necesitas clonar ni compilar:

```bash
claude mcp add postale \
  --env POSTALE_API_KEY=tu_api_key_aqui \
  -- npx -y postale-mcp
```

Para otros clientes, usa `npx` como comando con args `["-y", "postale-mcp"]` en los ejemplos JSON/TOML de abajo. (También funciona directo desde GitHub: `npx -y github:fmendezy/MCP-postale.io`.)

### Desde el código fuente

Clona y compila:

```bash
git clone https://github.com/fmendezy/MCP-postale.io.git
cd MCP-postale.io
npm install   # también compila mediante el script prepare
```

El binario del servidor es `dist/index.js`. Todos los clientes usan lo mismo: el comando `node /ruta/absoluta/a/MCP-postale.io/dist/index.js` y la variable de entorno `POSTALE_API_KEY`.

### Claude Code

```bash
claude mcp add postale \
  --env POSTALE_API_KEY=tu_api_key_aqui \
  -- node /ruta/absoluta/a/MCP-postale.io/dist/index.js
```

Luego ejecuta `/mcp` dentro de Claude Code para verificar la conexión. Agrega `--scope user` para tenerlo disponible en todos tus proyectos.

### Claude Desktop

Agrega a `claude_desktop_config.json` (Settings → Developer → Edit Config):

```json
{
  "mcpServers": {
    "postale": {
      "command": "node",
      "args": ["/ruta/absoluta/a/MCP-postale.io/dist/index.js"],
      "env": { "POSTALE_API_KEY": "tu_api_key_aqui" }
    }
  }
}
```

### OpenAI Codex CLI

Agrega a `~/.codex/config.toml`:

```toml
[mcp_servers.postale]
command = "node"
args = ["/ruta/absoluta/a/MCP-postale.io/dist/index.js"]

[mcp_servers.postale.env]
POSTALE_API_KEY = "tu_api_key_aqui"
```

### Cursor / Windsurf / otros clientes MCP

Cualquier cliente que soporte servidores MCP por stdio funciona con el mismo JSON de Claude Desktop (Cursor: `.cursor/mcp.json`; Windsurf: `~/.codeium/windsurf/mcp_config.json`).

## Configuración

| Variable de entorno | Requerida | Default | Descripción |
| --- | --- | --- | --- |
| `POSTALE_API_KEY` | sí | — | Tu API key de postale.io (se usa como username de HTTP Basic, según la API oficial) |
| `POSTALE_BASE_URL` | no | `https://postale.io` | Override de la URL base de la API |
| `POSTALE_TIMEOUT` | no | `30000` | Timeout de las peticiones en milisegundos |

## Herramientas disponibles

| Grupo | Herramientas |
| --- | --- |
| Dominios | `list_domains`, `get_domain`, `create_domain`, `update_domain`, `delete_domain` |
| DNS y DKIM | `get_domain_dns_record` (mx/spf/dkim/dmarc/verification/autoconfig/autodiscover), `get_domain_dkim`, `generate_domain_dkim`, `set_domain_dkim`, `delete_domain_dkim` |
| Branding | `get_domain_brand`, `update_domain_brand` |
| Estadísticas | `get_domain_stats`, `get_mailbox_stats` (correos entrantes/salientes, últimos 30 días) |
| Casillas | `list_mailboxes`, `get_mailbox`, `create_mailbox`, `update_mailbox`, `delete_mailbox`, `get_mailbox_sieve`, `update_mailbox_sieve`, `get_mailbox_quota`, `update_mailbox_quota` |
| Alias | `list_aliases`, `get_alias`, `create_alias`, `update_alias`, `delete_alias` |
| Logs | `list_email_logs`, `get_email_log_protocol`, `list_auth_logs` |

Mira [docs/TOOLS.md](docs/TOOLS.md) para todos los parámetros y prompts de ejemplo.

Los listados están paginados (máximo 25 ítems por página) y aceptan un parámetro de búsqueda `query` — las mismas reglas de la API subyacente.

## Prompts de ejemplo

Una vez conectado, pídele a tu agente cosas como:

- *"Lista todos mis dominios de postale.io y dime cuáles no tienen llaves DKIM."*
- *"Crea la casilla soporte@example.com con una contraseña fuerte aleatoria."*
- *"Verifica si los registros SPF y DMARC de example.com coinciden con lo que sugiere postale.io."*
- *"Muéstrame los intentos de entrega fallidos de ayer para example.com y la transcripción SMTP del primero."*
- *"Agrega una regla Sieve a ventas@example.com que archive los mensajes de @cliente.com en la carpeta Clientes."* (el agente debe obtener primero el script actual y enviar el script combinado)
- *"¿Quién inició sesión por IMAP el 2026-08-01 desde una IP fuera de Chile?"*

## Notas de seguridad

- La API key otorga **control total** sobre la cuenta: trátala como una contraseña de root. Prefiere archivos de configuración por cliente con permisos restrictivos en vez de perfiles de shell.
- Las herramientas destructivas exigen `confirm: true`; si le indicas a tu agente que confirme las acciones destructivas contigo (recomendado), nunca borrará nada por accidente.
- El servidor se comunica **solo** con `https://postale.io` (o tu `POSTALE_BASE_URL`) y nunca almacena ni registra tu key.

## Desarrollo

```bash
npm install
npm run build   # compila TypeScript a dist/
npm test        # smoke test: handshake MCP, lista de tools, validación, manejo de errores
npm run dev     # tsc --watch
```

El proyecto es intencionalmente pequeño: `src/client.ts` (cliente HTTP con Basic auth y mapeo de errores), `src/tools.ts` (definiciones de herramientas con schemas zod), `src/index.ts` (punto de entrada stdio).

Issues y PRs son bienvenidos.

## Licencia

[MIT](LICENSE)
