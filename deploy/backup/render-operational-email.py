"""Render the optional HTML part of host notifications using the backend email layout."""
from datetime import datetime, timezone
from html import escape
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
MESSAGES = {
    "backup-failure": ("Backup non riuscito", "L’operazione di backup o verifica ha restituito un errore.",
                       "Dettaglio dell’errore", "#ffa99f", "Controlla il log dell’operazione e l’esito dell’ultimo backup riuscito."),
    "backup-success": ("Operazione backup completata", "Il processo ha segnalato il completamento dell’operazione.",
                       "Esito del processo", "#73dcd3", "Il dettaglio indica quale operazione è stata completata."),
    "disk-warning": ("Spazio disco in esaurimento", "È stata raggiunta la soglia di attenzione.",
                     "Spazio occupato", "#ffd38a", "Verifica lo spazio disponibile prima del prossimo rilascio."),
    "disk-critical": ("Spazio disco critico", "È stata raggiunta la soglia critica configurata.",
                      "Spazio occupato", "#ffa99f", "Verifica subito lo spazio disponibile sul server."),
}


def html_text(value):
    return "<br>".join(escape(value).split("\n"))


def render(kind, detail, focus=None):
    template = HERE / "operational-email.html"  # Installed next to this script on the backup host.
    if not template.is_file():
        template = HERE.parents[1] / "backend/assets/operational-email.html"
    title, intro, label, accent, footer = MESSAGES[kind]
    fields = dict(area="Infrastruttura", title=title, intro=intro, accent=accent,
                  focusLabel=label, focus=focus or detail, footer=footer)
    rows = [("Data evento", datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"))]
    if focus:
        rows.insert(0, ("Dettaglio del controllo", detail))

    def substitute(match):
        if match.group(1) is None:
            return html_text(fields[match.group(2)])
        return "".join(re.sub(r"{{(label|value)}}", lambda m: html_text(label if m[1] == "label" else value),
                              match[1]) for label, value in rows)

    return re.sub(r"{{#rows}}([\s\S]*?){{/rows}}|{{(\w+)}}", substitute, template.read_text(encoding="utf-8"))


if __name__ == "__main__":
    # A JSON fragment for the existing Resend payload. Keep credentials out of the renderer.
    import json
    print(',"html":' + json.dumps(render(sys.argv[1], sys.stdin.read(), *sys.argv[2:]), ensure_ascii=False))
