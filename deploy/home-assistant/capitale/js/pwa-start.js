// La shell e il modulo che apre IndexedDB devono provenire dalla stessa release.
const version = "capitale-shell-v65";
const serviceWorker = navigator.serviceWorker;
const controller = serviceWorker?.controller;
const start = () => location.pathname.endsWith("/demo.html") ? import("./demo-app.js") : import("./app.js");

if (!controller || await workerVersion(controller) === version) {
  void serviceWorker?.register("./sw.js").catch(() => {});
  await start();
} else {
  serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
  const status = document.querySelector("#app p");
  status.textContent = "Aggiornamento di Capitale. Chiudi le schede aperte dell’app e riaprila.";
  await serviceWorker.register("./sw.js").catch(() => {
    status.textContent = "Aggiornamento non disponibile. Riapri Capitale con una connessione attiva.";
  });
}

function workerVersion(worker) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const answer = (value) => { clearTimeout(timeout); channel.port1.close(); resolve(value); };
    const timeout = setTimeout(() => answer(null), 800);
    channel.port1.onmessage = ({ data }) => answer(data);
    worker.postMessage("shell-version", [channel.port2]);
  });
}
