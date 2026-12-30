import { shared, setShared } from "herdr";
import { ownerAsks, sessionRows, worldTalks } from "../live.js";
import { asksOf } from "../asks.js";
import { quietTalks, talksOf, talkOfAsk } from "../talks.js";
import { MENU_ACT, PREFS } from "./shared.js";

export const openSession = ({ id, address, name }) => setShared(MENU_ACT, { name: "openAsked", kind: "session", id, address, sessionName: name, at: Date.now() });

export const talksMethods = {
  ownTalk() {
    if (this.side || !this.addr) return null;
    for (const [world, talks] of Object.entries(worldTalks()?.worlds ?? {})) {
      const talk = talks.find((x) => x.address === this.addr);
      if (talk) return { ...talk, world };
    }
    return null;
  },

  quietTalks() {
    const world = worldTalks() ? this.ledWorld() : null;
    return world ? quietTalks(talksOf(worldTalks(), world), asksOf(ownerAsks(), world)) : [];
  },

  talkAsked(ask) {
    return talkOfAsk(talksOf(worldTalks(), this.askWorld()), ask);
  },

  talksFolded: () => shared(PREFS)?.talksFolded === true,

  foldTalks(folded) {
    setShared(PREFS, { ...shared(PREFS), talksFolded: folded });
  },

  talksSig() {
    const talks = this.quietTalks();
    return talks.length ? `${this.talksFolded() ? "c" : "o"}${talks.length}` : "";
  },

  coordinatorOfTalk() {
    const talk = this.ownTalk();
    return talk?.talk ? sessionRows().find((row) => row.coordinates === talk.world && row.address) ?? null : null;
  },

  openTalk: openSession,
};
