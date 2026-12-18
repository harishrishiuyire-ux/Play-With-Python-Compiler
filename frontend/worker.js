// Runs Python away from the page, so an endless loop never freezes the editor.
import { loadPyodide } from "./vendor/pyodide/pyodide.mjs";

const RUNNER = `
import builtins, linecache, sys, traceback

def _run(source, read_line):
    def _input(prompt=""):
        sys.stdout.write(str(prompt))
        sys.stdout.flush()
        return read_line()
    builtins.input = _input
    linecache.cache["main.py"] = (len(source), None, source.splitlines(True), "main.py")
    line = None
    ok = True
    try:
        exec(compile(source, "main.py", "exec"), {"__name__": "__main__", "__builtins__": builtins})
    except SystemExit:
        pass
    except BaseException as error:
        ok = False
        tb = error.__traceback__
        while tb and tb.tb_frame.f_code.co_filename != "main.py":
            tb = tb.tb_next
        if isinstance(error, SyntaxError) and error.filename == "main.py":
            line = error.lineno
        step = tb
        while step:
            if step.tb_frame.f_code.co_filename == "main.py" and not isinstance(error, SyntaxError):
                line = step.tb_lineno
            step = step.tb_next
        sys.stdout.flush()
        sys.stderr.write("".join(traceback.format_exception(type(error), error, tb, limit=-12)))
        if isinstance(error, ModuleNotFoundError):
            sys.stderr.write("This site includes Python's standard library only.\\n")
    sys.stdout.flush()
    sys.stderr.flush()
    return [ok, line]
_run
`;

let signal, bytes, run;

// Waits here until the page has written the line the user typed.
function readLine() {
  if (!signal) throw new Error("input() needs a newer browser. Try the latest Chrome, Edge, Firefox or Safari.");
  Atomics.store(signal, 0, 0);
  postMessage({ type: "input" });
  Atomics.wait(signal, 0, 0);
  return new TextDecoder().decode(bytes.slice(0, signal[1]));
}

function writer(stream) {
  const decoder = new TextDecoder();
  return {
    isatty: true,
    write(buffer) {
      postMessage({ type: "output", stream, text: decoder.decode(buffer, { stream: true }) });
      return buffer.length;
    },
  };
}

onmessage = async ({ data }) => {
  if (data.type === "start") {
    if (data.shared) {
      signal = new Int32Array(data.shared, 0, 2);
      bytes = new Uint8Array(data.shared, 8);
    }
    try {
      const pyodide = await loadPyodide();
      pyodide.setStdout(writer("out"));
      pyodide.setStderr(writer("err"));
      pyodide.setStdin({ stdin: readLine });
      run = pyodide.runPython(RUNNER);
      postMessage({ type: "ready", version: pyodide.runPython("import sys; sys.version.split()[0]") });
    } catch (error) {
      postMessage({ type: "failed", text: String(error) });
    }
  } else if (data.type === "run") {
    const began = performance.now();
    try {
      const result = run(data.code, readLine);
      const [ok, line] = result.toJs();
      result.destroy();
      postMessage({ type: "done", ok, line, ms: performance.now() - began });
    } catch (error) {
      postMessage({ type: "crashed", text: String(error.message || error) });
    }
  }
};
