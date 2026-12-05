import { useEffect, useState } from "react";

type HealthResponse = {
  status: string;
  service: string;
  environment: string;
};

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    fetch("/api/health")
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return (await response.json()) as HealthResponse;
      })
      .then((data) => {
        if (active) {
          setHealth(data);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Unknown error");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
      <h1>Circuit Checker — Docker Dev Environment</h1>
      <p>Frontend placeholder running on React + TypeScript + Vite.</p>
      {health && (
        <p>
          Backend proxy (<code>/api/health</code>): <strong>{health.status}</strong> (
          {health.service}, {health.environment})
        </p>
      )}
      {error && (
        <p style={{ color: "crimson" }}>
          Backend proxy (<code>/api/health</code>) error: {error}
        </p>
      )}
    </main>
  );
}
