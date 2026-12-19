import "server-only";
import type { TemplateDefinition } from "./types";

// Ollama has NO authentication of its own - anyone who can reach port 11434
// can run models, pull models and delete them. A template that put it straight
// behind a public domain would be an open API on the user's server, so Ollama
// itself is never exposed: only an nginx in front of it is, and that answers
// 401 unless the request carries "Authorization: Bearer <OLLAMA_API_KEY>"
// (a generated 64-hex-char key, visible in Environment variables).
// nginx's image renders /etc/nginx/templates/*.template with envsubst, which
// swaps only the ${OLLAMA_API_KEY} reference - nginx's own $variables are untouched.
// The proxy doesn't buffer, so streamed tokens arrive as they are generated.
// CPU only: there is no GPU passthrough in Swarm mode, so stick to small models.
// Pull one with:
//   curl https://<your-domain>/api/pull -H "Authorization: Bearer <key>" -d '{"model":"llama3.2:1b"}'
export const ollamaTemplate: TemplateDefinition = {
  id: "ollama",
  exposedInnerService: "ollama-proxy",
  exposedPort: 80,
  envVars: [{ key: "OLLAMA_API_KEY", value: { type: "generatedSecret", bytes: 32 } }],
  files: [
    {
      path: "nginx/default.conf.template",
      content: `map $http_authorization $ollama_authorized {
    default 0;
    "Bearer \${OLLAMA_API_KEY}" 1;
}

server {
    listen 80;
    client_max_body_size 512m;

    location / {
        if ($ollama_authorized = 0) {
            add_header Content-Type application/json always;
            return 401 '{"error":"missing or invalid API key"}';
        }
        proxy_pass http://ollama:11434;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
`,
    },
  ],
  composeYaml: `services:
  ollama:
    image: ollama/ollama:0.40.25
    restart: unless-stopped
    volumes:
      - ollama-models:/root/.ollama

  ollama-proxy:
    image: nginx:1.30-alpine
    depends_on:
      - ollama
    environment:
      OLLAMA_API_KEY: \${OLLAMA_API_KEY}
      NGINX_ENVSUBST_FILTER: OLLAMA_API_KEY
    restart: unless-stopped
    volumes:
      - ../files/nginx/default.conf.template:/etc/nginx/templates/default.conf.template:ro

volumes:
  ollama-models:
`,
};
