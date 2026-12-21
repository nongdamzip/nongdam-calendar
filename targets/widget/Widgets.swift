import SwiftUI
import WidgetKit

// The feed the app writes (see buildFeed in src/lib/share.ts): the months around today.
let GROUP = "group.com.nongdam.calendar"
let SHARES = "https://firestore.googleapis.com/v1/projects/nongdam-calender/databases/(default)/documents/shares/"

struct Item: Codable {
  var k: String?; var n: String?; var t: String?; var s: String?; var f: String?
  var st: String?; var et: String?; var d: Int?; var h: Int?; var b: Int?; var c: String?; var note: String?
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
func key(_ d: Date) -> String { let c = cal.dateComponents([.year, .month, .day], from: d); return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!) }
func md(_ k: String) -> String { k.count == 10 ? "\(Int(k.dropFirst(5).prefix(2)) ?? 0)/\(Int(k.suffix(2)) ?? 0)" : k }
func dayOf(_ k: String) -> Date? {
  let p = k.split(separator: "-").compactMap { Int($0) }
  return p.count == 3 ? cal.date(from: DateComponents(year: p[0], month: p[1], day: p[2])) : nil
}
func wdOf(_ k: String) -> Int { dayOf(k).map { cal.component(.weekday, from: $0) - 1 } ?? 0 }

// ---- the app's colours (src/lib/theme.ts), light and dark ----
func ui(_ h: String) -> UIColor {
  let v = UInt64(h.dropFirst(), radix: 16) ?? 0
  return UIColor(red: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
}
func dyn(_ l: String, _ d: String) -> Color { Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? ui(d) : ui(l) }) }
func isDark(_ h: String) -> Bool {
  let v = UInt64(h.dropFirst(), radix: 16) ?? 0
  return Double((v >> 16) & 255) * 0.3 + Double((v >> 8) & 255) * 0.59 + Double(v & 255) * 0.11 < 135
}
let BG = dyn("#fbfaf5", "#17181d"), INK = dyn("#1d1d1b", "#f0ecdf"), SUB = dyn("#625f55", "#a9a598"), HAIR = dyn("#e4e0d3", "#303138")
let RED = dyn("#b83a22", "#ff8d75"), BLUE = dyn("#34549f", "#9db5f2"), NOBG = dyn("#dad5c3", "#3a3b42"), SUN = Color(uiColor: ui("#efdc6c"))
let PAL = [dyn("#5145a3", "#b9b0f0"), dyn("#ac3a22", "#ff9c86"), dyn("#56640f", "#c6d26a"), dyn("#963a5c", "#eaa9c0"), dyn("#2f529f", "#9db5f2"), dyn("#75600c", "#e8d66e")]
let BAND = [dyn("#b9b1e4", "#4c4585"), dyn("#f59a87", "#8c3d2c"), dyn("#cad573", "#57621f"), dyn("#e2b0c2", "#7b3f56"), dyn("#a5bcec", "#34508f"), dyn("#eedf82", "#6b5c18")]
let ROSE = PAL[3]

func slot(_ tag: String, _ slots: [String: Int]) -> Int { (slots[tag] ?? tag.unicodeScalars.reduce(0) { $0 + Int($1.value) }) % 6 }

struct Look { let bg: Color?; let fg: Color; let tag: Color }
func look(_ x: Item, _ slots: [String: Int]) -> Look {
  let tagc = x.tag.isEmpty ? INK : PAL[slot(x.tag, slots)]
  if x.h == 1 { return Look(bg: nil, fg: x.isBday ? ROSE : RED, tag: tagc) }
  if x.kind == "ann" { return Look(bg: nil, fg: ROSE, tag: tagc) }
  if x.kind == "todo" { return Look(bg: nil, fg: x.done ? SUB : INK, tag: tagc) }
  if let c = x.c, c.count == 7 {
    let fg = isDark(c) ? Color.white : Color(uiColor: ui("#1d1d1b"))
    return Look(bg: Color(uiColor: ui(c)), fg: fg, tag: fg)
  }
  if !x.tag.isEmpty { return Look(bg: BAND[slot(x.tag, slots)], fg: INK, tag: PAL[slot(x.tag, slots)]) }
  return Look(bg: NOBG, fg: INK, tag: INK)
}
/// project, then name, as the month in the app writes them
func label(_ x: Item, _ lk: Look) -> Text {
  let pre = x.kind == "todo" ? (x.done ? "☑ " : "☐ ") : ""
  let tag = x.tag.isEmpty ? Text("") : Text(x.tag + " ").fontWeight(.bold).foregroundColor(lk.tag)
  let t = Text(pre).foregroundColor(lk.fg) + tag + Text(x.name).foregroundColor(lk.fg)
  return x.done ? t.strikethrough() : t
}
func rank(_ x: Item) -> Int {
  switch x.kind {
  case "range": return 0
  case "ann": return 1
  case "todo": return 4
  default: return x.h == 1 ? 1 : (x.timed ? 3 : 2)
  }
}
func order(_ a: Item, _ b: Item) -> Bool {
  if rank(a) != rank(b) { return rank(a) < rank(b) }
  if a.kind == "range" && a.start != b.start { return a.start < b.start }
  if a.kind == "range" && a.end != b.end { return a.end > b.end }
  return (a.st ?? "") < (b.st ?? "")
}
func empty(_ feed: Feed?) -> some View {
  VStack(spacing: 4) {
    Text(feed == nil ? "NongdamTime 앱을 한 번 열어줘" : "다가오는 일정 없음").font(.system(size: 14, weight: .semibold)).foregroundColor(INK)
    Text(feed == nil ? "앱이 일정을 위젯에 넣어줘" : "앱에서 일정을 넣어봐").font(.system(size: 12)).foregroundColor(SUB)
  }.frame(maxWidth: .infinity, maxHeight: .infinity)
}

// ---- the month ----
struct Day { let key: String; let n: Int; let inMonth: Bool; let wd: Int }
func monthOf(_ now: Date) -> [[Day]] {
  let m = cal.dateComponents([.year, .month], from: now)
  let first = cal.date(from: m)!, lead = cal.component(.weekday, from: first) - 1
  let start = cal.date(byAdding: .day, value: -lead, to: first)!, count = cal.range(of: .day, in: .month, for: first)!.count
  return (0..<Int(ceil(Double(lead + count) / 7))).map { w in
    (0..<7).map { i in
      let d = cal.date(byAdding: .day, value: w * 7 + i, to: start)!
      return Day(key: key(d), n: cal.component(.day, from: d), inMonth: cal.component(.month, from: d) == m.month, wd: i)
    }
  }
}

struct MonthView: View {
  let e: Entry
  let FS: CGFloat = 9.5
  var body: some View {
    GeometryReader { g in grid(g.size) }.padding(.horizontal, 8).padding(.top, 10).padding(.bottom, 6)
  }
  func grid(_ size: CGSize) -> some View {
    let now = e.date, today = key(now), weeks = monthOf(now), items = e.feed?.items ?? [], slots = e.feed?.slots ?? [:]
    let m = cal.dateComponents([.year, .month, .day, .weekday], from: now)
    let headH: CGFloat = 22, wdH: CGFloat = 15, cw = size.width / 7
    let rowH = (size.height - headH - wdH) / CGFloat(weeks.count), lineH = FS + 3
    let lines = max(0, Int((rowH - 0.5 - 14) / lineH))
    return VStack(spacing: 0) {
      HStack(alignment: .firstTextBaseline, spacing: 5) {
        Text("\(m.month!)월").font(.system(size: 17, weight: .bold)).foregroundColor(INK)
        Text(String(m.year!)).font(.system(size: 11)).foregroundColor(SUB)
        Spacer(minLength: 0)
        Text("오늘 \(m.day!)일 \(WD[m.weekday! - 1])요일").font(.system(size: 11, weight: .medium)).foregroundColor(SUB)
      }.padding(.horizontal, 2).frame(height: headH)
      HStack(spacing: 0) {
        ForEach(0..<7, id: \.self) { i in
          Text(WD[i]).font(.system(size: 10, weight: .semibold)).foregroundColor(i == 0 ? RED : i == 6 ? BLUE : SUB)
            .frame(width: cw, height: wdH)
        }
      }
      ForEach(Array(weeks.enumerated()), id: \.offset) { _, week in
        VStack(spacing: 0) {
          Rectangle().fill(HAIR).frame(height: 0.5)
          HStack(alignment: .top, spacing: 0) {
            ForEach(Array(week.enumerated()), id: \.offset) { _, day in
              cell(day, items.filter { $0.on(day.key) }.sorted(by: order), slots, today, cw, rowH - 0.5, lines)
            }
          }
        }.frame(height: rowH)
      }
    }
  }
  func cell(_ day: Day, _ xs: [Item], _ slots: [String: Int], _ today: String, _ w: CGFloat, _ h: CGFloat, _ lines: Int) -> some View {
    let more = xs.count > lines, shown = more ? Array(xs.prefix(max(lines - 1, 0))) : xs
    let off = xs.contains { $0.h == 1 && !$0.isBday }
    let numColor = off || day.wd == 0 ? RED : day.wd == 6 ? BLUE : INK
    return VStack(alignment: .leading, spacing: 1) {
      Text("\(day.n)").font(.system(size: 10, weight: day.key == today ? .bold : .medium)).foregroundColor(day.key == today ? Color(uiColor: ui("#1d1d1b")) : numColor)
        .frame(minWidth: 15, minHeight: 12).background(day.key == today ? Capsule().fill(SUN) : nil).padding(.leading, 1).padding(.top, 1)
      ForEach(Array(shown.enumerated()), id: \.offset) { _, x in bar(x, day, slots, w) }
      if more && lines > 0 {
        Text("+\(xs.count - shown.count)").font(.system(size: FS, weight: .medium)).foregroundColor(SUB).padding(.leading, 2).frame(height: FS + 2)
      }
      Spacer(minLength: 0)
    }.frame(width: w, height: h, alignment: .topLeading).opacity(day.inMonth ? 1 : 0.4)
  }
  /// one line of a day: cut where the cell ends, with no "…", so as much of the name shows as fits
  func bar(_ x: Item, _ day: Day, _ slots: [String: Int], _ w: CGFloat) -> some View {
    let lk = look(x, slots), range = x.kind == "range", goesOn = range && x.start < day.key && day.wd != 0
    let gap: CGFloat = range ? 0 : 1
    return (goesOn ? Text(" ") : label(x, lk)).font(.system(size: FS, weight: .medium)).lineLimit(1).fixedSize()
      .padding(.leading, lk.bg == nil ? 1 : 2)
      .frame(width: w - gap, height: FS + 2, alignment: .leading)
      .background(lk.bg ?? Color.clear).clipped()
      .frame(width: w, alignment: .leading)
  }
}

// ---- what is coming up ----
struct Row { let item: Item; let day: String }
func upcoming(_ feed: Feed?, _ today: String) -> [Row] {
  (feed?.items ?? []).filter { $0.end >= today && !$0.done }
    .map { Row(item: $0, day: max($0.start, today)) }
    .sorted { $0.day != $1.day ? $0.day < $1.day : order($0.item, $1.item) }
}
func when(_ x: Item) -> String {
  switch x.kind {
  case "range": return "~" + md(x.end)
  case "todo": return "할일"
  case "ann": return (x.note ?? "").isEmpty ? "기념일" : x.note!
  default: return x.h == 1 ? "" : x.timed ? (x.st ?? "") : "종일"
  }
}

struct ListView: View {
  let e: Entry
  let large: Bool
  var body: some View {
    GeometryReader { g in content(g.size) }.padding(.horizontal, 12).padding(.vertical, 12)
  }
  func content(_ size: CGSize) -> some View {
    let today = key(e.date), m = cal.dateComponents([.month, .day, .weekday], from: e.date), slots = e.feed?.slots ?? [:]
    let headH: CGFloat = large ? 44 : 0, rowH: CGFloat = 26
    let rows = Array(upcoming(e.feed, today).prefix(max(1, Int((size.height - headH) / rowH))))
    let mast = VStack(alignment: .leading, spacing: 0) {
      Text("\(m.day!)").font(.system(size: 34, weight: .light)).foregroundColor(INK).monospacedDigit()
      Text("\(WD[m.weekday! - 1])요일").font(.system(size: 13, weight: .semibold)).foregroundColor(INK)
      Text("\(m.month!)월").font(.system(size: 11)).foregroundColor(SUB)
    }
    let list = VStack(alignment: .leading, spacing: 2) {
      if rows.isEmpty { empty(e.feed) }
      ForEach(Array(rows.enumerated()), id: \.offset) { i, r in
        row(r, i == 0 || rows[i - 1].day != r.day, today, slots).frame(height: rowH - 2)
      }
      Spacer(minLength: 0)
    }
    return Group {
      if large {
        VStack(alignment: .leading, spacing: 0) {
          HStack(alignment: .lastTextBaseline, spacing: 8) {
            Text("\(m.day!)").font(.system(size: 34, weight: .light)).foregroundColor(INK).monospacedDigit()
            Rectangle().fill(INK).frame(height: 2).padding(.bottom, 8)
            VStack(alignment: .trailing, spacing: 0) {
              Text("\(m.month!)월").font(.system(size: 11)).foregroundColor(SUB)
              Text("\(WD[m.weekday! - 1])요일").font(.system(size: 13, weight: .semibold)).foregroundColor(INK)
            }
          }.frame(height: headH, alignment: .top)
          list
        }
      } else {
        HStack(alignment: .top, spacing: 10) { mast.frame(width: 52, alignment: .leading); list }
      }
    }
  }
  func row(_ r: Row, _ first: Bool, _ today: String, _ slots: [String: Int]) -> some View {
    let x = r.item, lk = look(x, slots), w = when(x)
    let dayText = r.day == today ? "오늘" : md(r.day)
    return HStack(spacing: 6) {
      Text(first ? dayText : "").font(.system(size: 11, weight: .semibold)).foregroundColor(r.day == today ? PAL[0] : SUB).monospacedDigit()
        .frame(width: 40, alignment: .leading)
      HStack(spacing: 4) {
        label(x, lk).font(.system(size: 12, weight: .semibold)).lineLimit(1).fixedSize()
          .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading).clipped()
        if !w.isEmpty { Text(w).font(.system(size: 11)).foregroundColor(lk.fg).monospacedDigit().lineLimit(1).fixedSize() }
      }
      .padding(.horizontal, lk.bg == nil ? 2 : 6)
      .frame(maxHeight: .infinity)
      .background(lk.bg ?? Color.clear)
    }
  }
}

// ---- the widgets ----
let OPEN = URL(string: "nongdam://")

struct MonthWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "month", provider: Provider()) { e in
      MonthView(e: e).containerBackground(BG, for: .widget).widgetURL(OPEN)
    }
    .configurationDisplayName("달력")
    .description("이번 달 일정을 칸마다 보여줘.")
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
  }
}
#endif
