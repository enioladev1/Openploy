import "server-only";
import type { TemplateDefinition } from "./types";

// Official rabbitmq image, the "management" variant, which adds the web UI on
// 15672 - that is what the domain routes to. The AMQP port (5672) is not
// published: apps on this platform reach the broker by its service name over
// the stack network, and nothing on the internet needs to speak AMQP to it.
// - RabbitMQ names its data directory after the node, and the node name
//   defaults to the container hostname, which Swarm changes on every restart;
//   a fixed node name keeps the queues and users between restarts.
// - The built-in "guest" user is only allowed from localhost; the login here is
//   a generated admin user (both values are visible in Environment variables).
export const rabbitmqTemplate: TemplateDefinition = {
  id: "rabbitmq",
  exposedInnerService: "rabbitmq",
  exposedPort: 15672,
  envVars: [
    { key: "RABBITMQ_DEFAULT_USER", value: { type: "fixed", value: "admin" } },
    { key: "RABBITMQ_DEFAULT_PASS", value: { type: "generatedSecret", bytes: 16 } },
  ],
  composeYaml: `services:
  rabbitmq:
    image: rabbitmq:4.4.2-management
    environment:
      RABBITMQ_NODENAME: rabbit@localhost
      RABBITMQ_DEFAULT_USER: \${RABBITMQ_DEFAULT_USER}
      RABBITMQ_DEFAULT_PASS: \${RABBITMQ_DEFAULT_PASS}
    restart: unless-stopped
    volumes:
      - rabbitmq-data:/var/lib/rabbitmq

volumes:
  rabbitmq-data:
`,
};
