// The deployment operator chooses the inference service. Request bodies never choose a host.
export function modelURL(
  value = process.env.PILLAR_MODEL_ORIGIN || "http://127.0.0.1:11434",
) {
  const url = new URL(value);
  const local = [
    "localhost",
    "127.0.0.1",
    "[::1]",
    "model",
    "ollama",
    "host.docker.internal",
  ].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(url.protocol === "http:" && local)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw Error("Invalid model origin");
  return url.origin + "/api/chat";
}
export function modelChat(init) {
  return fetch(modelURL(), { ...init, redirect: "error" });
}
