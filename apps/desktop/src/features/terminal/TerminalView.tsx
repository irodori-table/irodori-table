import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import "@xterm/xterm/css/xterm.css";
import {
  ptyKill,
  ptyResize,
  ptySpawn,
  ptyWrite,
  type PtyEvent,
} from "@/lib/tauri/pty";

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Derive the xterm palette from the app's theme CSS variables (light/dark/custom). */
function readXtermTheme(el: HTMLElement): {
  background: string;
  foreground: string;
} {
  const styles = getComputedStyle(el);
  const background = styles.getPropertyValue("--editor-bg").trim() || "#1a1b1e";
  const foreground = styles.getPropertyValue("--text").trim() || "#e6e6e6";
  return { background, foreground };
}

/**
 * One xterm.js terminal bound to a PTY session. WebGL rendering gives it
 * Ghostty/WezTerm-class throughput; output is base64-decoded from the channel.
 * The palette follows the app theme via CSS variables.
 */
export function TerminalView({ active }: { active: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const idRef = useRef<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const term = new Terminal({
      fontSize: 13,
      fontFamily:
        'ui-monospace, "SF Mono", "JetBrains Mono", "Cascadia Code", Menlo, Consolas, monospace',
      cursorBlink: true,
      allowProposedApi: true,
      theme: readXtermTheme(container),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    try {
      term.loadAddon(new WebglAddon());
    } catch {
      // WebGL unavailable (e.g. headless) — fall back to the canvas/DOM renderer.
    }
    fit.fit();
    termRef.current = term;
    fitRef.current = fit;

    // Keep the palette in sync when the app theme changes.
    const themeRoot =
      container.closest<HTMLElement>(".app-root") ?? document.documentElement;
    const themeObserver = new MutationObserver(() => {
      term.options.theme = readXtermTheme(container);
    });
    themeObserver.observe(themeRoot, {
      attributes: true,
      attributeFilter: ["data-theme", "class", "style"],
    });

    let disposed = false;
    // Input typed, or a terminal report emitted, before the session has an id.
    // Windows' ConPTY asks for the cursor position as it starts and prints
    // nothing until it is told, so this must not be dropped.
    let pending = "";
    const dataSub = term.onData((data) => {
      const id = idRef.current;
      if (id) void ptyWrite(id, data);
      else pending += data;
    });

    void ptySpawn({ cols: term.cols, rows: term.rows }, (event: PtyEvent) => {
      if (disposed) return;
      if (event.type === "data") {
        term.write(decodeBase64(event.data));
      } else if (event.type === "exit") {
        term.write("\r\n\x1b[90m[process exited]\x1b[0m\r\n");
      }
    })
      .then((id) => {
        if (disposed) {
          void ptyKill(id);
          return;
        }
        idRef.current = id;
        if (pending) void ptyWrite(id, pending);
        pending = "";
      })
      .catch((error) => {
        term.write(`\r\n\x1b[31m${String(error)}\x1b[0m\r\n`);
      });

    const resizeObserver = new ResizeObserver(() => {
      fit.fit();
      const id = idRef.current;
      if (id) void ptyResize(id, term.cols, term.rows);
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      dataSub.dispose();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      const id = idRef.current;
      if (id) void ptyKill(id);
      term.dispose();
    };
  }, []);

  // Refit + focus when this tab becomes active (it was display:none before).
  useEffect(() => {
    if (!active) return;
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;
    fit.fit();
    const id = idRef.current;
    if (id) void ptyResize(id, term.cols, term.rows);
    term.focus();
  }, [active]);

  return <div className="terminal-view" ref={containerRef} />;
}
