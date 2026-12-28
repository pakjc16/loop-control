// LOOP 센서 도우미: 창 없이 모든 PC 센서를 1초마다 읽어 같은 폴더의 sensors.json에 쓴다.
// LibreHardwareMonitorLib (MPL-2.0) 사용. 읽기 전용이며 팬이나 전압을 바꾸지 않는다.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using LibreHardwareMonitor.Hardware;

static class LoopSensor {
  const int VERSION = 1;
  static readonly string Dir = AppDomain.CurrentDomain.BaseDirectory;
  static void Log(string s) { try { File.WriteAllText(Path.Combine(Dir, "sensor.log"), DateTime.Now + " " + s); } catch { } }

  static string Unit(SensorType t) {
    switch (t.ToString()) {
      case "Voltage": return "V"; case "Current": return "A"; case "Power": return "W"; case "Clock": return "MHz"; case "Temperature": return "°C";
      case "Load": case "Control": case "Level": case "Humidity": return "%"; case "Frequency": return "Hz"; case "Fan": return "RPM"; case "Flow": return "L/h";
      case "Factor": return "x"; case "Data": return "GB"; case "SmallData": return "MB"; case "Throughput": return "MB/s"; case "TimeSpan": return "s";
      case "Energy": return "mWh"; case "Noise": return "dBA"; case "Conductivity": return "µS/cm"; case "Timing": return "ns"; default: return "";
    }
  }
  static void Str(StringBuilder b, string s) {
    b.Append('"');
    foreach (char c in s ?? "") { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < 32) b.Append(' '); else b.Append(c); }
    b.Append('"');
  }
  static void Update(IHardware h, bool slow) {
    if (h.HardwareType == HardwareType.Storage && !slow) return; // 디스크를 계속 깨우지 않도록 30초마다
    try { h.Update(); } catch { }
    foreach (IHardware s in h.SubHardware) Update(s, slow);
  }
  static void Write(IHardware h, string group, StringBuilder b, ref bool first) {
    foreach (ISensor s in h.Sensors) {
      if (!s.Value.HasValue) continue;
      double v = s.Value.Value;
      if (double.IsNaN(v) || double.IsInfinity(v)) continue;
      if (s.SensorType == SensorType.Throughput) v /= 1048576.0;
      if (!first) b.Append(','); first = false;
      b.Append('['); Str(b, s.Identifier.ToString()); b.Append(','); Str(b, s.Name); b.Append(','); Str(b, group); b.Append(','); Str(b, s.SensorType.ToString()); b.Append(',');
      Str(b, Unit(s.SensorType)); b.Append(',').Append(v.ToString("0.####", CultureInfo.InvariantCulture)).Append(']');
    }
    foreach (IHardware s in h.SubHardware) Write(s, group, b, ref first);
  }
  static bool LoopRunning() { foreach (Process p in Process.GetProcessesByName("LOOP")) { p.Dispose(); return true; } return false; }

  static int Main(string[] args) {
    bool once = args.Length > 0 && args[0] == "--once";
    try { return Run(args, once); } catch (Exception e) { Log(e.ToString()); return 1; }
  }
  static int Run(string[] args, bool once) {
    bool mine;
    using (var mutex = new Mutex(true, "Global\\LoopSensorHelper", out mine)) {
      if (!mine) return 0;
      // LOOP가 지워졌으면 자동 실행도 스스로 해제한다
      if (!once && args.Length > 0 && !File.Exists(args[0])) { Process.Start(new ProcessStartInfo("schtasks.exe", "/delete /tn \"LOOP Sensor\" /f") { UseShellExecute = false, CreateNoWindow = true }); return 0; }
      // Controller(팬 컨트롤러)는 일부러 끈다: QUADRO를 LOOP와 동시에 열지 않기 위해
      var pc = new Computer();
      pc.Open();
      // 한 종류를 못 읽어도 나머지는 계속 읽는다
      var notes = new StringBuilder("started v" + VERSION);
      Action<string, Action> on = (name, f) => { try { f(); } catch (Exception e) { notes.Append("\r\n" + name + ": " + e.Message); } };
      on("CPU", () => pc.IsCpuEnabled = true); on("Motherboard", () => pc.IsMotherboardEnabled = true); on("GPU", () => pc.IsGpuEnabled = true); on("Memory", () => pc.IsMemoryEnabled = true);
      on("Storage", () => pc.IsStorageEnabled = true); on("Network", () => pc.IsNetworkEnabled = true); on("PSU", () => pc.IsPsuEnabled = true); on("Battery", () => pc.IsBatteryEnabled = true);
      Log(notes.ToString());
      string file = Path.Combine(Dir, "sensors.json"), tmp = file + ".tmp";
      for (long n = 0; ; n++) {
        if (!once && !LoopRunning()) { Thread.Sleep(3000); continue; }
        var sw = Stopwatch.StartNew();
        var b = new StringBuilder(65536);
        b.Append("{\"v\":").Append(VERSION).Append(",\"t\":").Append((long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds).Append(",\"s\":[");
        bool first = true;
        foreach (IHardware h in pc.Hardware) { Update(h, n % 30 == 0); Write(h, h.Name, b, ref first); }
        b.Append("]}");
        try { File.WriteAllText(tmp, b.ToString(), new UTF8Encoding(false)); if (File.Exists(file)) File.Replace(tmp, file, null); else File.Move(tmp, file); } catch (Exception) { }
        if (once) { pc.Close(); return 0; }
        Thread.Sleep((int)Math.Max(100, 1000 - sw.ElapsedMilliseconds));
      }
    }
  }
}
