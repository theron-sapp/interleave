/** Pass platform and locale settings to Playwright and the optional compiler, without forwarding arbitrary application variables. */
export function childEnvironment() {
  const env: Record<string,string> = {};
  for (const key of ["PATH", "HOME", "USERPROFILE", "SystemRoot", "WINDIR", "LOCALAPPDATA", "APPDATA",
    "TMP", "TEMP", "TMPDIR", "LANG", "LC_ALL", "TZ", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR"]) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return env;
}
