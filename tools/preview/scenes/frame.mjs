import { cx0, both, text, imp, tr, modImp } from "./kit.mjs";
import { h_flex, v_flex, div } from "../dom-stub.mjs";
import { sidebar } from "./fixtures.mjs";
import { tabsHost, TABS_SIZE, paneHead, claude } from "./tabs.mjs";

const D = text("frame");
const { brandView } = await imp("ui/brand.js");
const { STRIPE, TIP, tipView } = await modImp("patchbay-tabs", "stripe.js");
const TASKS = { "patchbay.tasks.state": { pub: Date.now() + 1, badge: 3 }, "patchbay.ideas": { count: 5 } };
const WINDOWS_ABOVE_TASKS = 3;
const SIDE_W = 288;
const BRAND_H = 46;
const STRIPE_W = STRIPE.width;
const CARD_GAP = 8;
const WINDOW = { width: SIDE_W + TABS_SIZE.width + STRIPE_W, height: 560 };
const STATUS_H = 28;
const AGENTS = [{ status: "working" }, { status: "blocked" }, { status: "done" }, { status: "idle" }, { status: "blocked" }];
const STATUS_HOST = { agents: AGENTS,
  spaces: [{ id: "sp1", active: true, name: "herdr-patchbay", branch: "main", tabs: [{ id: "tab1", active: true }] }] };
const NODES = [{ id: "stripe" }, { id: "files" }, { id: "changes" }];

export const FRAME = Object.freeze({ side: SIDE_W, tabs: TABS_SIZE.height, gap: CARD_GAP, stripe: STRIPE_W, status: STATUS_H, ...WINDOW });

export function frameWindow(tk, dark) {
  const c = tk.color;
  const bar = tabsHost(tk, dark, { nodes: NODES }).render(cx0);
  const stripe = tabsHost(tk, dark, { nodes: NODES, props: { stripe: true }, more: TASKS, fields: { start: 0 } }).render(cx0);
  const status = tabsHost(tk, dark, { props: { status: true }, host: STATUS_HOST }).render(cx0);
  const head = paneHead(tk, dark, { program: claude, status: "working" });
  const left = v_flex().w(SIDE_W).h_full().flex_none().bg(c.side)
    .child(div().h(BRAND_H).flex_none().child(brandView({ rail: false, mac: true }, tk, (k) => tr(k), { jump() {}, toggle() {} })))
    .child(v_flex().flex_1().min_h(0).overflow_hidden().child(sidebar(tk, "worlds")));
  const card = v_flex().flex_1().min_h(0).mx(CARD_GAP).mb(CARD_GAP).rounded(tk.size.rBox).bg(c.panel)
    .overflow_hidden().child(div().h(tk.size.head).flex_none().child(head));
  const work = v_flex().flex_1().min_w(0).h_full().bg(c.side)
    .child(div().h(TABS_SIZE.height).flex_none().bg(c.side).child(bar))
    .child(card)
    .child(div().h(STATUS_H).flex_none().bg(c.side).child(status));
  const edge = (tk.size.head - STRIPE.button) / 2;
  const tipBottom = edge + WINDOWS_ABOVE_TASKS * (STRIPE.button + STRIPE.gap) + (STRIPE.button - tk.size.row) / 2;
  return h_flex().size_full().relative().bg(c.side).child(left).child(work)
    .child(v_flex().w(STRIPE_W).h_full().flex_none().child(stripe))
    .child(h_flex().absolute().bottom(tipBottom).right(STRIPE_W + TIP.gap).w(TIP.width).h(tk.size.row)
      .child(tipView({ tk, c }, tr("tasks.title"), tr("tasks.key"))));
}

both("window-frame", { ...WINDOW, hover: ["stripe-tasks"] }, (tk, dark) => ({ note: D.note, build: () => frameWindow(tk, dark) }));
