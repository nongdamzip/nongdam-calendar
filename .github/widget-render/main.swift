// Draws the widgets with made-up items, light and dark, for a look without an iPhone (Widget check).
import SwiftUI
import UIKit

func day(_ n: Int) -> String { key(cal.date(byAdding: .day, value: n, to: Date())!) }
let sample = Feed(at: 1, items: [
  Item(k: "range", n: "제주 여행", t: "", s: day(1), f: day(4)),
  Item(k: "event", n: "치과 정기검진", t: "", s: day(0), f: day(0), st: "10:00", et: "11:00"),
  Item(k: "event", n: "촬영 미팅 사전 준비", t: "proj", s: day(0), f: day(0), st: "14:00", et: "15:00"),
  Item(k: "todo", n: "원고 마감 정리하기", t: "", s: day(0), f: day(0)),
  Item(k: "todo", n: "장보기", t: "", s: day(0), f: day(0), d: 1),
  Item(k: "event", n: "스튜디오 촬영", t: "proj", s: day(2), f: day(2)),
  Item(k: "event", n: "점심 약속", t: "", s: day(3), f: day(3), st: "12:30", et: "13:30", c: "#22273a"),
  Item(k: "ann", n: "엄마 생신", t: "", s: day(5), f: day(5), note: "음력"),
  Item(k: "event", n: "성탄절", t: "", s: day(4), f: day(4), h: 1),
  Item(k: "event", n: "디자인 리뷰 회의", t: "work", s: day(6), f: day(6), st: "16:00", et: "17:00"),
  Item(k: "event", n: "아주아주 긴 이름의 일정이 어디까지 보이나", t: "", s: day(-3), f: day(-3)),
  Item(k: "event", n: "요가", t: "", s: day(-5), f: day(-5), st: "07:00", et: "08:00"),
  Item(k: "event", n: "요가", t: "", s: day(-2), f: day(-2), st: "07:00", et: "08:00"),
  Item(k: "event", n: "프로젝트 킥오프", t: "work", s: day(-2), f: day(-2)),
  Item(k: "event", n: "저녁", t: "", s: day(-2), f: day(-2), st: "19:00", et: "21:00"),
], slots: ["proj": 0, "work": 4])
let e = Entry(date: Date(), feed: sample)

@MainActor func draw<V: View>(_ name: String, _ w: CGFloat, _ h: CGFloat, _ v: V) {
  for dark in [false, true] {
    let r = ImageRenderer(content: v.frame(width: w, height: h).background(BG).environment(\.colorScheme, dark ? .dark : .light))
    r.scale = 2
    guard let png = r.uiImage?.pngData() else { print("no image for", name); continue }
    print("PNG \(name)-\(dark ? "dark" : "light") " + png.base64EncodedString())
  }
}
@main enum Render {
  @MainActor static func main() {
    draw("month", 364, 382, MonthView(e: e))
    draw("list-medium", 364, 170, ListView(e: e, large: false))
    draw("list-large", 364, 382, ListView(e: e, large: true))
    draw("today-small", 170, 170, TodayView(e: e))
    draw("today-empty", 170, 170, TodayView(e: Entry(date: Date(), feed: Feed(at: 1, items: [], slots: [:]))))
  }
}
