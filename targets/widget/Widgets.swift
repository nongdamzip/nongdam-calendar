import AppIntents
import SwiftUI
import WidgetKit

// The feed the app writes (see buildFeed in src/lib/share.ts): the months around today.
let GROUP = "group.com.nongdam.calendar"
let SHARES = "https://firestore.googleapis.com/v1/projects/nongdam-calender/databases/(default)/documents/shares/"

struct Item: Codable {
  var k: String?; var n: String?; var t: String?; var s: String?; var f: String?
  var st: String?; var et: String?; var d: Int?; var h: Int?; var b: Int?; var c: String?; var note: String?; var i: String?
  var kind: String { k ?? "event" }
  var name: String { n ?? "" }
  var tag: String { t ?? "" }
  var start: String { s ?? "" }
  var end: String { (f ?? "").isEmpty ? start : f! }
  var timed: Bool { !(st ?? "").isEmpty }
  var done: Bool { d == 1 }
  var isBday: Bool { b == 1 || (h == 1 && name.contains("생일")) }
  func on(_ day: String) -> Bool { start <= day && day <= end }
}
struct Feed: Codable { var at: Double?; var items: [Item]; var slots: [String: Int]? }

func decode(_ raw: String) -> Feed? { raw.data(using: .utf8).flatMap { try? JSONDecoder().decode(Feed.self, from: $0) } }
func localFeed() -> Feed? { UserDefaults(suiteName: GROUP)?.string(forKey: "feed").flatMap(decode) }

/// The same feed as the app sent it to the server: it carries what other devices changed.
func remoteFeed() async -> (Feed, String)? {
  guard let code = UserDefaults(suiteName: GROUP)?.string(forKey: "code"), !code.isEmpty,
        let url = URL(string: SHARES + code + "?quotaUser=w\(Int(Date().timeIntervalSince1970 / 300))") else { return nil }
  var req = URLRequest(url: url)
  req.cachePolicy = .reloadIgnoringLocalCacheData
  req.timeoutInterval = 12
  guard let got = try? await URLSession.shared.data(for: req), (got.1 as? HTTPURLResponse)?.statusCode == 200,
        let doc = try? JSONSerialization.jsonObject(with: got.0) as? [String: Any],
        let fields = doc["fields"] as? [String: Any], let json = fields["json"] as? [String: Any],
        let raw = json["stringValue"] as? String, let feed = decode(raw) else { return nil }
  return (feed, raw)
}

struct Entry: TimelineEntry { let date: Date; let feed: Feed? }

struct Provider: TimelineProvider {
  func placeholder(in context: Context) -> Entry { Entry(date: Date(), feed: nil) }
  func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(Entry(date: Date(), feed: localFeed())) }
  func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
    Task {
      var feed = localFeed()
      if let got = await remoteFeed(), (got.0.at ?? 0) > (feed?.at ?? 0) {
        feed = got.0
        UserDefaults(suiteName: GROUP)?.set(got.1, forKey: "feed")
      }
      let now = Date(), midnight = cal.startOfDay(for: now.addingTimeInterval(86400))
      // a new day at midnight; the server's copy every 15 minutes (the app itself reloads the widget at once)
      completion(Timeline(entries: [Entry(date: now, feed: feed), Entry(date: midnight.addingTimeInterval(1), feed: feed)],
                          policy: .after(now.addingTimeInterval(15 * 60))))
    }
  }
}

// ---- dates ----
let cal: Calendar = { var c = Calendar(identifier: .gregorian); c.locale = Locale(identifier: "ko_KR"); c.firstWeekday = 1; return c }()
let WD = Array("일월화수목금토").map(String.init)
let MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
func key(_ d: Date) -> String { let c = cal.dateComponents([.year, .month, .day], from: d); return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!) }
func md(_ k: String) -> String { k.count == 10 ? "\(Int(k.dropFirst(5).prefix(2)) ?? 0)/\(Int(k.suffix(2)) ?? 0)" : k }
func dayOf(_ k: String) -> Date? {
  let p = k.split(separator: "-").compactMap { Int($0) }
  return p.count == 3 ? cal.date(from: DateComponents(year: p[0], month: p[1], day: p[2])) : nil
}
func wdOf(_ k: String) -> Int { dayOf(k).map { cal.component(.weekday, from: $0) - 1 } ?? 0 }
func hm(_ d: Date) -> String { let c = cal.dateComponents([.hour, .minute], from: d); return String(format: "%02d:%02d", c.hour!, c.minute!) }

// ---- the colours of the app and of its Claude widget, light and dark ----
func ui(_ h: String) -> UIColor {
  let v = UInt64(h.dropFirst(), radix: 16) ?? 0
  return UIColor(red: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
}
func dyn(_ l: String, _ d: String) -> Color { Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? ui(d) : ui(l) }) }
func rgb(_ h: String) -> [Double] { let v = UInt64(h.dropFirst(), radix: 16) ?? 0; return [Double((v >> 16) & 255), Double((v >> 8) & 255), Double(v & 255)] }
func isDark(_ h: String) -> Bool { let c = rgb(h); return c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 < 135 }
func mix(_ a: String, _ b: String, _ t: Double) -> String {
  let x = rgb(a), y = rgb(b)
  return "#" + (0..<3).map { String(format: "%02x", Int((x[$0] * t + y[$0] * (1 - t)).rounded())) }.joined()
}
let BG = dyn("#FBFAF5", "#17171A"), INK = dyn("#1D1D1B", "#F2F0E8"), GRAY = INK.opacity(0.7), MUTED = INK.opacity(0.62)
let RED = dyn("#A8321F", "#FF9C86"), ACC = dyn("#5145A3", "#B9B0F0"), NOBG = dyn("#dad5c3", "#3a3b42"), SUN = Color(uiColor: ui("#EFDC6C"))
let PAL = [dyn("#5145A3", "#B9B0F0"), dyn("#AC3A22", "#FF9C86"), dyn("#56640F", "#C6D26A"), dyn("#963A5C", "#EAA9C0"), dyn("#2F529F", "#9DB5F2"), dyn("#75600C", "#E8D66E")]
let BAND = [dyn("#B9B1E4", "#4C4585"), dyn("#F59A87", "#8C3D2C"), dyn("#CAD573", "#57621F"), dyn("#E2B0C2", "#7B3F56"), dyn("#A5BCEC", "#34508F"), dyn("#EEDF82", "#6B5C18")]
let ROSE = PAL[3]
let E: CGFloat = 11 // every item's text

/// the project name in bold, then the title, as one line of text
func named(_ x: Item, _ mark: String = "") -> Text {
  (x.tag.isEmpty ? Text(mark) : Text(mark) + Text(x.tag + " ").fontWeight(.bold)) + Text(x.name)
}
func slot(_ tag: String, _ slots: [String: Int]) -> Int { (slots[tag] ?? tag.unicodeScalars.reduce(0) { $0 + Int($1.value) }) % 6 }

/// the app's colours: an own colour (from Google) first, then the project's, then the plain band
struct Look { let bg: Color?; let fg: Color }
func look(_ x: Item, _ slots: [String: Int]) -> Look {
  if x.h == 1 { return Look(bg: nil, fg: x.isBday ? ROSE : RED) }
  if x.kind == "todo" { return Look(bg: nil, fg: INK) }
  if let c = x.c, c.count == 7 { return Look(bg: Color(uiColor: ui(c)), fg: isDark(c) ? .white : Color(uiColor: ui("#1d1d1b"))) }
  return Look(bg: x.tag.isEmpty ? NOBG : BAND[slot(x.tag, slots)], fg: INK)
}
/// the line of a range, or a project's name with no band under it
func lineInk(_ x: Item, _ slots: [String: Int]) -> Color {
  if let c = x.c, c.count == 7 { return dyn(mix(c, "#1d1d1b", 0.62), mix(c, "#f0ecdf", 0.62)) }
  return x.tag.isEmpty ? INK : PAL[slot(x.tag, slots)]
}
func ord(_ x: Item) -> Int { x.kind == "ann" ? -1 : x.kind == "todo" ? 1 : x.kind == "range" ? 2 : 0 }
/// as the app's lists: by kind, whole-day events before those with a time, then by time
func order(_ a: Item, _ b: Item) -> Bool {
  if ord(a) != ord(b) { return ord(a) < ord(b) }
  if a.kind == "event" && b.kind == "event" && a.timed != b.timed { return !a.timed }
  return (a.st ?? "") < (b.st ?? "")
}
func days(_ x: Item) -> Int {
  guard let a = dayOf(x.start), let b = dayOf(x.end) else { return 0 }
  return cal.dateComponents([.day], from: a, to: b).day ?? 0
}
/// as the app's month (MonthGrid): holidays, then kind, then the earlier start, the longer one, the time
func gridOrder(_ a: Item, _ b: Item) -> Bool {
  if (a.h == 1) != (b.h == 1) { return a.h == 1 }
  if ord(a) != ord(b) { return ord(a) < ord(b) }
  if a.start != b.start { return a.start < b.start }
  if a.kind == "event" && b.kind == "event" && a.timed != b.timed { return !a.timed }
  if days(a) != days(b) { return days(a) > days(b) }
  return (a.st ?? "") < (b.st ?? "")
}
struct Placed { let x: Item; let i: Int; let j: Int }
/// a week as the app lays it out: each item on the first row free across all its days (a to-do under
/// what its day has, a range under everything on its days); rows past max are counted, per day, as more
func layout(_ week: [Day], _ all: [Item], _ max: Int) -> (rows: [[Placed]], more: [Int]) {
  let a = week[0].key, z = week[6].key
  var occ: [[Bool]] = [], more = Array(repeating: 0, count: 7), rows: [[Placed]] = []
  for x in all.filter({ !$0.start.isEmpty && $0.start <= z && $0.end >= a }).sorted(by: gridOrder) {
    let i = week.firstIndex { $0.key >= x.start } ?? 0, j = week.lastIndex { $0.key <= x.end } ?? 6
    func below(_ p: Int, _ q: Int) -> Int {
      var m = 0
      for (r, o) in occ.enumerated() where o[p...q].contains(true) { m = r + 1 }
      return m
    }
    var r = x.kind == "range" ? below(i, j) : x.kind == "todo" ? below(i, i) : 0
    while true {
      if r >= occ.count { occ.append(Array(repeating: false, count: 7)) }
      if !occ[r][i...j].contains(true) { break }
      r += 1
    }
    for k in i...j { occ[r][k] = true }
    if r >= max { for k in i...j { more[k] += 1 }; continue }
    while rows.count <= r { rows.append([]) }
    rows[r].append(Placed(x: x, i: i, j: j))
  }
  return (rows, more)
}

// ---- what the buttons do: they run in the widget, and WidgetKit draws it again after ----
let shelf = UserDefaults(suiteName: GROUP)
struct MonthStep: AppIntent {
  static var title: LocalizedStringResource = "달 넘기기"
  @Parameter(title: "by") var by: Int
  init() {}
  init(by: Int) { self.by = by }
  func perform() async throws -> some IntentResult {
    let v = by == 0 ? 0 : max(-1, min(2, (shelf?.integer(forKey: "view") ?? 0) + by))
    shelf?.set(v, forKey: "view")
    return .result()
  }
}
struct Refresh: AppIntent {
  static var title: LocalizedStringResource = "새로고침"
  func perform() async throws -> some IntentResult { .result() }
}
/// tick or untick a to-do: shown at once, and written for the app beside the feed (checks/<code>), as the Claude widget does
struct Tick: AppIntent {
  static var title: LocalizedStringResource = "할일 체크"
  @Parameter(title: "id") var id: String
  @Parameter(title: "done") var done: Bool
  init() {}
  init(id: String, done: Bool) { self.id = id; self.done = done }
  func perform() async throws -> some IntentResult {
    var ticks = (shelf?.dictionary(forKey: "ticks") as? [String: String]) ?? [:]
    // what it shows now: a tick made here, else as it came (done where it lives)
    let v = (ticks[id] ?? (done ? "1" : "0")) == "1" ? "0" : "1"
    ticks[id] = v
    shelf?.set(ticks, forKey: "ticks")
    // for the app, which takes them when it next opens: no code or server needed on this iPhone
    var pending = (shelf?.string(forKey: "pending")?.data(using: .utf8)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] } ?? [:]
    pending[id] = v
    if let d = try? JSONSerialization.data(withJSONObject: pending) { shelf?.set(String(data: d, encoding: .utf8), forKey: "pending") }
    if let code = shelf?.string(forKey: "code"), !code.isEmpty,
       let url = URL(string: SHARES.replacingOccurrences(of: "/shares/", with: "/checks/") + code + "?updateMask.fieldPaths=" + id) {
      var req = URLRequest(url: url)
      req.httpMethod = "PATCH"
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.httpBody = try? JSONSerialization.data(withJSONObject: ["fields": [id: ["stringValue": v]]])
      _ = try? await URLSession.shared.data(for: req)
    }
    return .result()
  }
}
/// a to-do shows ticked when it was ticked here, or came done (in the app, Reminders, Google)
func ticked(_ x: Item) -> Bool {
  guard let i = x.i, let t = (shelf?.dictionary(forKey: "ticks") as? [String: String])?[i] else { return x.done }
  return t == "1"
}

func round(_ icon: String, _ intent: some AppIntent, hidden: Bool = false) -> some View {
  Button(intent: intent) { Image(systemName: icon).font(.system(size: 17)).foregroundColor(GRAY).frame(width: 32, height: 32) }
    .buttonStyle(.plain).opacity(hidden ? 0 : 1).disabled(hidden)
}

// ---- the month, as the Claude widget drew it: laid out 3/2 as large and drawn at 2/3 ----
struct Day { let key: String; let n: Int; let inMonth: Bool; let wd: Int }
func monthOf(_ d: Date) -> [[Day]] {
  let m = cal.dateComponents([.year, .month], from: d)
  let first = cal.date(from: m)!, lead = cal.component(.weekday, from: first) - 1
  let start = cal.date(byAdding: .day, value: -lead, to: first)!, count = cal.range(of: .day, in: .month, for: first)!.count
  return (0..<Int(ceil(Double(lead + count) / 7))).map { w in
    (0..<7).map { i in
      let x = cal.date(byAdding: .day, value: w * 7 + i, to: start)!
      return Day(key: key(x), n: cal.component(.day, from: x), inMonth: cal.component(.month, from: x) == m.month, wd: i)
    }
  }
}

struct MonthView: View {
  let e: Entry
  let K: CGFloat = 2.0 / 3.0, DH: CGFloat = 15, RH: CGFloat = 15, MH: CGFloat = 12, wdH: CGFloat = 16
  var body: some View {
    GeometryReader { g in month(g.size) }.padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 10)
      .widgetURL(shownURL())
  }
  /// a tap opens the app at the month shown here
  func shownURL() -> URL? {
    let view = shelf?.integer(forKey: "view") ?? 0, shown = cal.date(byAdding: .month, value: view, to: e.date) ?? e.date
    let c = cal.dateComponents([.year, .month], from: shown)
    return URL(string: String(format: "nongdam://month/%04d-%02d", c.year!, c.month!)) ?? OPEN
  }
  func month(_ size: CGSize) -> some View {
    let view = shelf?.integer(forKey: "view") ?? 0, shown = cal.date(byAdding: .month, value: view, to: e.date) ?? e.date
    let mc = cal.dateComponents([.year, .month], from: shown), weeks = monthOf(shown), today = key(e.date), slots = e.feed?.slots ?? [:]
    let headH: CGFloat = 36, W = size.width, H = size.height - headH
    let w0 = floor(W / K), h0 = floor(H / K), cw = floor(w0 / 7)
    let wh = floor((h0 - wdH - 2 - CGFloat(weeks.count) * 0.5) / CGFloat(weeks.count))
    // a done to-do stays, ticked, as in the app
    let all = (e.feed?.items ?? []).filter { (!$0.done || $0.kind == "todo") && !$0.name.isEmpty }
    return VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 8) {
        Button(intent: MonthStep(by: 0)) {
          Text(MON[mc.month! - 1]).font(.system(size: 28)).foregroundColor(INK).fixedSize().frame(height: 36, alignment: .leading)
        }.buttonStyle(.plain)
        Rectangle().fill(INK).frame(height: 1.5)
        Text("’" + String(String(mc.year!).suffix(2))).font(.system(size: 28)).foregroundColor(INK).fixedSize()
        HStack(spacing: 0) {
          round("chevron.left", MonthStep(by: -1), hidden: view <= -1)
          round("chevron.right", MonthStep(by: 1), hidden: view >= 2)
          round("arrow.clockwise", Refresh())
        }
      }.frame(height: headH)
      VStack(alignment: .leading, spacing: 0) {
        HStack(spacing: 0) {
          ForEach(0..<7, id: \.self) { i in
            Text(WD[i]).font(.system(size: E)).foregroundColor(i == 0 ? RED : GRAY).frame(width: cw, height: wdH, alignment: .leading)
          }
        }
        ForEach(Array(weeks.enumerated()), id: \.offset) { _, week in
          Rectangle().fill(MUTED).frame(width: cw * 7, height: 0.5)
          weekView(week, all, slots, today, cw, wh - 0.5)
        }
      }
      .frame(width: cw * 7, height: h0, alignment: .topLeading)
      .scaleEffect(K, anchor: .topLeading)
      .frame(width: W, height: H, alignment: .topLeading)
    }
  }
  func weekView(_ week: [Day], _ all: [Item], _ slots: [String: Int], _ today: String, _ cw: CGFloat, _ wh: CGFloat) -> some View {
    let fit = max(0, Int((wh - DH - 2) / (RH + 1))), fitMore = max(0, Int((wh - DH - 2 - MH) / (RH + 1)))
    let first = layout(week, all, fit)
    let L = first.more.contains(where: { $0 > 0 }) ? layout(week, all, fitMore) : first
    let more = L.more.contains(where: { $0 > 0 })
    return VStack(alignment: .leading, spacing: 1) {
      HStack(spacing: 0) {
        ForEach(Array(week.enumerated()), id: \.offset) { _, day in number(day, all, today).frame(width: cw, height: DH, alignment: .leading) }
      }
      ForEach(Array(L.rows.enumerated()), id: \.offset) { _, row in rowView(row, week, slots, cw) }
      if more {
        HStack(spacing: 0) {
          ForEach(0..<7, id: \.self) { i in
            Text(L.more[i] > 0 ? "…" : " ").font(.system(size: E)).foregroundColor(GRAY).frame(width: cw, height: MH, alignment: .trailing)
          }
        }
      }
      Spacer(minLength: 0)
    }.frame(width: cw * 7, height: wh, alignment: .topLeading).clipped()
  }
  @ViewBuilder func number(_ day: Day, _ all: [Item], _ today: String) -> some View {
    let red = day.wd == 0 || all.contains { $0.on(day.key) && $0.h == 1 && !$0.isBday }
    let num = String(format: "%02d", day.n)
    if day.key == today {
      ZStack {
        Circle().fill(SUN).frame(width: 18, height: 18)
        Text(num).font(.system(size: E, weight: .bold, design: .monospaced)).foregroundColor(Color(uiColor: ui("#1D1D1B")))
      }.frame(width: 22, height: DH)
    } else {
      Text(num).font(.system(size: E, design: .monospaced)).foregroundColor(!day.inMonth ? MUTED : red ? RED : INK).frame(width: 24, height: DH)
    }
  }
  /// one row of a week: each item across the days it covers, with empty room between
  func rowView(_ row: [Placed], _ week: [Day], _ slots: [String: Int], _ cw: CGFloat) -> some View {
    var at = 0
    let parts: [(Placed, Int)] = row.sorted { $0.i < $1.i }.map { p in
      defer { at = p.j + 1 }
      return (p, p.i - at)
    }
    return HStack(spacing: 0) {
      ForEach(Array(parts.enumerated()), id: \.offset) { _, q in
        Color.clear.frame(width: CGFloat(q.1) * cw, height: RH)
        piece(q.0.x, week, slots, CGFloat(q.0.j - q.0.i + 1) * cw)
      }
      Spacer(minLength: 0)
    }.frame(width: cw * 7, height: RH, alignment: .leading)
  }
  /// an item across its days: an event's band, a to-do with its box, or a range's line (its name, an arrow where it ends)
  @ViewBuilder func piece(_ x: Item, _ week: [Day], _ slots: [String: Int], _ w: CGFloat) -> some View {
    if x.kind == "range" {
      let c = lineInk(x, slots), from = x.start < week[0].key, to = x.end > week[6].key
      HStack(spacing: 3) {
        if from { Rectangle().fill(c).frame(width: 5, height: 1.5) }
        named(x).font(.system(size: E, weight: .medium)).foregroundColor(c).lineLimit(1).layoutPriority(1)
        if to {
          Rectangle().fill(c).frame(minWidth: 8).frame(height: 1.5)
        } else {
          ZStack(alignment: .trailing) {
            Rectangle().fill(c).frame(height: 1.5)
            Path { p in p.move(to: .zero); p.addLine(to: CGPoint(x: 6, y: 4.5)); p.addLine(to: CGPoint(x: 0, y: 9)) }
              .stroke(c, style: StrokeStyle(lineWidth: 1.5, lineCap: .round, lineJoin: .round)).frame(width: 6, height: 9)
          }.frame(minWidth: 12).frame(height: 10)
        }
      }
      .padding(.leading, from ? 0 : 2).padding(.trailing, to ? 0 : 2)
      .frame(width: w, height: RH, alignment: .leading).clipped()
    } else {
      let o = look(x, slots), mark = x.kind == "todo" ? (ticked(x) ? "☑ " : "☐ ") : x.kind == "event" && x.timed ? "· " : ""
      // as in the app, the name runs on to the band's edge: as many letters as it holds, with no "…"
      named(x, mark).font(.system(size: E, weight: .medium)).foregroundColor(o.fg).lineLimit(1).fixedSize()
        .padding(.leading, 2)
        // a hair of the widget's own background before the next day, so blocks side by side stay apart
        .frame(width: w - 1.5, height: RH, alignment: .leading)
        .background(o.bg ?? Color.clear).clipped()
        .frame(width: w, alignment: .leading)
    }
  }
}

// ---- what is coming up, as the Claude list widget drew it ----
struct Row { let item: Item; let day: String }
/// what is still ahead, by day: a range under way stands at today, a timed event goes once it ends
func ahead(_ feed: Feed?, _ now: Date) -> [Row] {
  let today = key(now), t = hm(now)
  return (feed?.items ?? []).filter { (!$0.done || $0.kind == "todo") && !$0.name.isEmpty && $0.end >= today }
    .map { Row(item: $0, day: max($0.start, today)) }
    .filter { !($0.day == today && $0.item.kind == "event" && $0.item.timed && ($0.item.et ?? "99") <= t && $0.item.end == $0.item.start) }
    .sorted { $0.day != $1.day ? $0.day < $1.day : order($0.item, $1.item) }
}
func detail(_ x: Item) -> String {
  switch x.kind {
  case "range": return md(x.end) + "까지"
  case "todo": return "할일"
  case "ann": return (x.note ?? "").isEmpty ? "기념일" : x.note!
  default: return x.h == 1 ? (x.name.contains("생일") ? "생일" : "휴일") : x.timed ? (x.st ?? "") + "–" + (x.et ?? "") : "종일"
  }
}

struct ListView: View {
  let e: Entry
  let large: Bool
  var body: some View {
    GeometryReader { g in content(g.size) }.padding(16)
  }
  func content(_ size: CGSize) -> some View {
    let today = key(e.date), m = cal.dateComponents([.month, .day, .weekday], from: e.date), slots = e.feed?.slots ?? [:]
    let head: CGFloat = large ? 60 : 40, big: CGFloat = large ? 48 : 34
    let room = size.height - head - 8, fit = max(1, min(large ? 11 : 3, Int(room / 40))), rowH = max(36, floor(room / CGFloat(fit))) - 2
    let all = ahead(e.feed, e.date)
    // today keeps its place: when nothing of it is left, one line says so
    let gap = e.feed != nil && all.first?.day != today
    let rows = Array(all.prefix(max(gap ? 0 : 1, Int((room + 2) / (rowH + 2)) - (gap ? 1 : 0))))
    return VStack(alignment: .leading, spacing: 2) {
      ZStack(alignment: .topTrailing) {
        HStack(spacing: 10) {
          Text("\(m.day!)").font(.system(size: big)).foregroundColor(INK).fixedSize()
          Rectangle().fill(INK).frame(minWidth: 12, maxWidth: .infinity).frame(height: 2)
          VStack(alignment: .trailing, spacing: 0) {
            Text("\(m.month!)월").font(.system(size: 13)).foregroundColor(GRAY).fixedSize()
            Text("\(WD[m.weekday! - 1])요일").font(.system(size: 15, weight: .semibold)).foregroundColor(INK).fixedSize()
          }
        }.padding(.trailing, 32).frame(height: head)
        HStack { round("arrow.clockwise", Refresh()) }.frame(height: head)
      }
      if gap {
        HStack(spacing: 8) {
          Text(large ? "오늘 " + WD[m.weekday! - 1] : "오늘").font(.system(size: E, weight: .semibold)).monospacedDigit().foregroundColor(ACC)
            .lineLimit(1).frame(width: large ? 56 : 40, alignment: .leading)
          Text("더 이상 일정 없음").font(.system(size: E, weight: .semibold)).foregroundColor(GRAY).lineLimit(1)
            .padding(.horizontal, 6).frame(maxWidth: .infinity, alignment: .leading)
        }.frame(height: rowH)
      }
      if all.isEmpty && !gap {
        VStack(alignment: .leading, spacing: 4) {
          Text("앱을 열어 주세요").font(.system(size: 17, weight: .semibold)).foregroundColor(INK)
          Text("앱을 열면 일정이 표시됩니다").font(.system(size: 13)).foregroundColor(GRAY)
        }.padding(.top, 8)
      }
      ForEach(Array(rows.enumerated()), id: \.offset) { i, r in
        row(r, i == 0 || rows[i - 1].day != r.day, i == 0 && !gap, today, slots, rowH)
      }
      Spacer(minLength: 0)
    }
  }
  func row(_ r: Row, _ first: Bool, _ next: Bool, _ today: String, _ slots: [String: Int], _ h: CGFloat) -> some View {
    let x = r.item, o = look(x, slots), done = x.kind == "todo" && ticked(x)
    let day = r.day == today ? "오늘" : md(r.day)
    return HStack(spacing: 8) {
      Text(large ? day + " " + WD[wdOf(r.day)] : day).font(.system(size: E, weight: .semibold)).monospacedDigit().foregroundColor(next ? ACC : INK)
        .lineLimit(1).frame(width: large ? 56 : 40, alignment: .leading).opacity(first ? 1 : 0)
      if x.kind == "todo", let i = x.i {
        Button(intent: Tick(id: i, done: x.done)) {
          Image(systemName: done ? "checkmark.square" : "square").font(.system(size: 17)).foregroundColor(done ? ACC : GRAY).frame(width: 34, height: 34)
        }.buttonStyle(.plain)
      }
      HStack(spacing: 6) {
        if !x.tag.isEmpty {
          Text(x.tag).font(.system(size: E, weight: .bold)).foregroundColor(o.bg != nil ? o.fg : lineInk(x, slots)).lineLimit(1).fixedSize()
        }
        Text(x.name).font(.system(size: E, weight: .semibold)).foregroundColor(done ? GRAY : o.fg).lineLimit(1).fixedSize()
          .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading).clipped()
        Text(done ? "끝냄" : detail(x)).font(.system(size: E)).monospacedDigit().foregroundColor(done ? GRAY : o.fg).lineLimit(1).fixedSize()
      }
      .padding(.horizontal, 6)
      .frame(height: max(32, h - 2))
      .background(o.bg ?? Color.clear)
    }.frame(height: h)
  }
}

// ---- today, small: the day and what is on it ----
struct TodayView: View {
  let e: Entry
  var body: some View {
    let today = key(e.date), m = cal.dateComponents([.month, .day, .weekday], from: e.date), slots = e.feed?.slots ?? [:]
    // to-dos left from earlier days come first, then the day's own
    let late = (e.feed?.items ?? []).filter { $0.kind == "todo" && !$0.done && !ticked($0) && !$0.name.isEmpty && !$0.start.isEmpty && $0.end < today }
      .sorted { $0.start < $1.start }
    let items = late + (e.feed?.items ?? []).filter { !$0.name.isEmpty && $0.on(today) }
      .sorted { ($0.kind == "todo" && ticked($0)) != ($1.kind == "todo" && ticked($1)) ? !($0.kind == "todo" && ticked($0)) : order($0, $1) }
    let shown = Array(items.prefix(4)), more = items.count - shown.count
    return VStack(alignment: .leading, spacing: 3) {
      HStack(alignment: .center, spacing: 6) {
        Text("\(m.day!)").font(.system(size: 30)).foregroundColor(INK).fixedSize()
        VStack(alignment: .leading, spacing: 0) {
          Text("\(m.month!)월").font(.system(size: 11)).foregroundColor(GRAY).fixedSize()
          Text("\(WD[m.weekday! - 1])요일").font(.system(size: 13, weight: .semibold)).foregroundColor(INK).fixedSize()
        }
        Spacer(minLength: 0)
      }.frame(height: 36)
      Rectangle().fill(INK).frame(height: 1.5).padding(.bottom, 3)
      if shown.isEmpty {
        Text(e.feed == nil ? "앱을 열어 주세요" : "오늘 일정 없음").font(.system(size: 13, weight: .semibold)).foregroundColor(GRAY).padding(.top, 4)
      }
      ForEach(Array(shown.enumerated()), id: \.offset) { _, x in line(x, slots, today) }
      if more > 0 { Text("+\(more)").font(.system(size: 10, weight: .semibold)).foregroundColor(GRAY) }
      Spacer(minLength: 0)
    }.padding(12)
  }
  func line(_ x: Item, _ slots: [String: Int], _ today: String) -> some View {
    let o = look(x, slots), done = x.kind == "todo" && ticked(x), late = x.kind == "todo" && x.end < today
    return HStack(spacing: 4) {
      if x.kind == "todo", let i = x.i {
        Button(intent: Tick(id: i, done: x.done)) {
          Image(systemName: done ? "checkmark.square" : "square").font(.system(size: 13)).foregroundColor(done ? ACC : GRAY)
        }.buttonStyle(.plain)
      } else if x.timed {
        Text(x.st ?? "").font(.system(size: 10, weight: .medium)).monospacedDigit().foregroundColor(GRAY).fixedSize()
      }
      if late && !done {
        Text(md(x.start)).font(.system(size: 10, weight: .medium)).monospacedDigit().foregroundColor(RED).fixedSize()
      }
      named(x).font(.system(size: E, weight: .semibold))
        .foregroundColor(done ? GRAY : x.kind == "todo" || x.timed ? INK : o.fg).strikethrough(done).lineLimit(1)
        .padding(.horizontal, x.kind == "todo" || x.timed || o.bg == nil ? 0 : 4).padding(.vertical, 1)
        .background(x.kind == "todo" || x.timed ? Color.clear : (o.bg ?? Color.clear))
      Spacer(minLength: 0)
    }.frame(height: 22)
  }
}

struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "today", provider: Provider()) { e in
      TodayView(e: e).containerBackground(BG, for: .widget).widgetURL(OPEN)
    }
    .configurationDisplayName("오늘")
    .description("오늘 일정과 할일을 간단히 봅니다.")
    .supportedFamilies([.systemSmall])
    .contentMarginsDisabled()
  }
}

// ---- the widgets ----
let OPEN = URL(string: "nongdam://")

struct MonthWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "month", provider: Provider()) { e in
      MonthView(e: e).containerBackground(BG, for: .widget)
    }
    .configurationDisplayName("달력")
    .description("이번 달 일정을 한눈에 봅니다.")
    .supportedFamilies([.systemLarge, .systemExtraLarge])
    .contentMarginsDisabled()
  }
}

struct ListWidgetView: View {
  @Environment(\.widgetFamily) var family
  let e: Entry
  var body: some View { ListView(e: e, large: family != .systemMedium) }
}

struct ListWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "list", provider: Provider()) { e in
      ListWidgetView(e: e).containerBackground(BG, for: .widget).widgetURL(OPEN)
    }
    .configurationDisplayName("일정 목록")
    .description("오늘부터 다가오는 일정과 할일.")
    .supportedFamilies([.systemMedium, .systemLarge])
    .contentMarginsDisabled()
  }
}

#if !RENDER
@main
struct NongdamWidgets: WidgetBundle {
  var body: some Widget {
    MonthWidget()
    ListWidget()
    TodayWidget()
  }
}
#endif
