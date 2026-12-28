# Wissensnavigator · App V032

Dieses Verzeichnis enthält nur die öffentliche PWA. Alle Dateien zusammen in das bestehende Veröffentlichungsverzeichnis übernehmen. index.html und sw.js liegen dort direkt nebeneinander. Die vorhandene Seitenadresse beibehalten. Die Anwendung funktioniert auch unter einem Projektpfad.

Vor dem Import lokale Änderungen als Gesamtsicherung exportieren. Die App öffnen, die Version V032 prüfen und das private Komplettpaket mit Wissensnetz über den lokalen JSON-Import laden. Über Wissensnetz lassen sich Verbindungen zur aktuellen Auswahl öffnen. „Alle Einstiege“ führt zu den Registern. Ältere Pakete bleiben ohne zusätzliche Netzansicht lesbar.

Importe werden im jeweiligen Browserprofil in IndexedDB gespeichert. Die Datenbank ist an den Ursprung der Website gebunden. Nur vertrauenswürdige Anwendungen unter demselben Ursprung betreiben. Private Datenpakete, Offline-HTML mit eingebetteten Inhalten und Rückexporte dürfen nicht ins Repository. diagnose.html prüft die statischen Dateien. build-info.json enthält die Version der Oberfläche. Den Offline-Cache verwaltet sw.js.
