"""Pétri — laboratoire de vie artificielle.

Lancement :  python app.py [--port 8000] [--no-browser]
Ouvre automatiquement http://localhost:8000 (ou le prochain port libre).
Aucune dépendance : bibliothèque standard Python uniquement.

Sauvegardes des mondes : dossier `saves/` à côté de ce fichier, API JSON sous /api/saves
(voir CONTRAT_SIM.md).
"""
import argparse
import http.server
import json
import os
import re
import socketserver
import threading
import webbrowser
from urllib.parse import unquote, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
SAVES = os.path.join(ROOT, "saves")
PORT = 8000
MAX_BODY = 20 * 1024 * 1024  # 20 Mo, largement assez pour un monde
NAME_RE = re.compile(r"^[\w\- ]{1,60}$", re.UNICODE)


def save_path(name):
    """Chemin du fichier d'une sauvegarde, ou None si le nom est refusé."""
    name = name.strip()
    if not NAME_RE.match(name) or name.startswith("."):
        return None
    return os.path.join(SAVES, name + ".json")


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".json": "application/json",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=STATIC, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):  # console silencieuse
        pass

    # ---------- réponses JSON ----------
    def send_json(self, code, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def api_name(self):
        """Renvoie (est_api, nom) pour /api/saves et /api/saves/<nom>."""
        path = urlparse(self.path).path
        if path in ("/api/saves", "/api/saves/"):
            return True, None
        if path.startswith("/api/saves/"):
            return True, unquote(path[len("/api/saves/"):])
        return False, None

    # ---------- routes ----------
    def do_GET(self):
        is_api, name = self.api_name()
        if not is_api:
            return super().do_GET()
        if name is None:
            items = []
            if os.path.isdir(SAVES):
                for f in os.listdir(SAVES):
                    if f.endswith(".json"):
                        st = os.stat(os.path.join(SAVES, f))
                        items.append({"name": f[:-5], "size": st.st_size, "mtime": int(st.st_mtime)})
            items.sort(key=lambda x: -x["mtime"])
            return self.send_json(200, items)
        p = save_path(name)
        if not p:
            return self.send_json(400, {"error": "Nom de sauvegarde invalide."})
        if not os.path.isfile(p):
            return self.send_json(404, {"error": f"Aucune sauvegarde nommée « {name} »."})
        with open(p, "rb") as fh:
            body = fh.read()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_PUT(self):
        is_api, name = self.api_name()
        if not is_api or name is None:
            return self.send_json(404, {"error": "Adresse inconnue."})
        p = save_path(name)
        if not p:
            return self.send_json(400, {"error": "Nom invalide : 1 à 60 caractères, lettres, chiffres, espaces, - et _."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            return self.send_json(413, {"error": "Monde vide ou trop gros (20 Mo maximum)."})
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return self.send_json(400, {"error": "Le contenu envoyé n'est pas du JSON valide."})
        if not isinstance(data, dict) or data.get("app") != "petri":
            return self.send_json(400, {"error": "Ce n'est pas un monde Pétri."})
        os.makedirs(SAVES, exist_ok=True)
        tmp = p + ".tmp"
        with open(tmp, "wb") as fh:
            fh.write(raw)
        os.replace(tmp, p)  # écriture atomique : pas de fichier à moitié écrit
        return self.send_json(200, {"ok": True})

    def do_DELETE(self):
        is_api, name = self.api_name()
        if not is_api or name is None:
            return self.send_json(404, {"error": "Adresse inconnue."})
        p = save_path(name)
        if not p:
            return self.send_json(400, {"error": "Nom de sauvegarde invalide."})
        if not os.path.isfile(p):
            return self.send_json(404, {"error": f"Aucune sauvegarde nommée « {name} »."})
        os.remove(p)
        return self.send_json(200, {"ok": True})


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    ap = argparse.ArgumentParser(description="Pétri — laboratoire de vie artificielle")
    ap.add_argument("--port", type=int, default=PORT, help="port de départ (défaut 8000)")
    ap.add_argument("--no-browser", action="store_true", help="ne pas ouvrir le navigateur")
    args = ap.parse_args()

    port = args.port
    while True:
        try:
            httpd = Server(("127.0.0.1", port), Handler)
            break
        except OSError:
            port += 1
            if port > args.port + 50:
                raise SystemExit(f"Aucun port libre entre {args.port} et {args.port + 50}.")
    url = f"http://localhost:{port}"
    print(f"Pétri en ligne sur {url}  (Ctrl+C pour arrêter)")
    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt.")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
