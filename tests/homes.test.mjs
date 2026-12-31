// The home finder: reading listings, what fits, and who can see it.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { covers, withSearch } from "../src/homes/search.ts";
import { freeFrom, shortTerm } from "../src/homes/words.ts";
import { comparer, fits, groupSame } from "../src/homes/match.ts";
import { addressIn, findPlace, kmBetween, neighbourhood, wayFrom } from "../src/homes/places.ts";
import { craigslistSearch, readCraigslistListing, readCraigslistSearch, readKijiji, readZumper, zumperSearches } from "../src/homes/read.ts";
import { DEFAULTS } from "../src/homes/types.ts";
import { homesIn, readView, viewQuery } from "../src/homes/view.ts";
import { startSite } from "./server.mjs";

const home = { title: "a house", body: "", price: 5000, beds: 3, baths: 3, sqft: null, lat: DEFAULTS.lat, lon: DEFAULTS.lon, area: "", availableOn: null, features: [] };

describe("what fits", () => {
  const ok = (part, settings) => fits({ ...home, ...part }, { ...DEFAULTS, ...settings });
  test("rent, rooms and distance", () => {
    assert.ok(ok({}));
    assert.ok(ok({ price: 6000 }));
    assert.ok(!ok({ price: 6001 }));
    assert.ok(ok({ price: 1500 }));
    assert.ok(!ok({ price: 1499 }));
    assert.ok(!ok({ price: null }));
    assert.ok(!ok({ beds: 2 }));
    assert.ok(!ok({ baths: 2.5 }));
    assert.ok(ok({ baths: null }));
    assert.ok(!ok({ lat: DEFAULTS.lat + 0.05 })); // 5.6 km
  });
  test("move-in day, words and things I don't want", () => {
    assert.ok(ok({ availableOn: "2027-02-01" }));
    assert.ok(!ok({ availableOn: "2027-02-02" }));
    assert.ok(ok({ availableOn: "2027-02-02" }, { moveIn: null }));
    assert.ok(!ok({ body: "Basement suite" }, { hideWords: ["basement"] }));
    assert.ok(!ok({ features: ["furnished"] }, { avoid: ["furnished"] }));
  });
  test("the same home posted twice is one home", () => {
    const near = { ...home, lat: home.lat + 0.0005 };
    const pricier = { ...home, price: 5100 };
    assert.deepEqual(groupSame([home, pricier, near]), [[home, near], [pricier]]);
    // a photo in common, on a site that's vague about where and with other rent
    const a = { ...home, prints: ["f0f0f0f0f0f0f0f0", "123456789abcdef0"] };
    const b = { ...home, price: 5100, lat: home.lat + 0.008, prints: ["f0f0f0f0f0f0f0f1"] };
    assert.equal(groupSame([a, b]).length, 1);
    assert.equal(groupSame([a, { ...b, prints: ["0f0f0f0f0f0f0f0f"] }]).length, 2);
    assert.equal(groupSame([a, { ...b, beds: 4 }]).length, 2);
    assert.equal(groupSame([a, { ...b, price: 6000 }]).length, 2);
  });
  test("someone's own search, on top of mine", () => {
    const mine = withSearch(DEFAULTS, {});
    assert.deepEqual(mine, DEFAULTS);
    const wider = withSearch(DEFAULTS, { minBeds: 2, place: "Kitsilano", moveIn: null });
    assert.deepEqual([wider.minBeds, wider.lat, wider.moveIn, wider.maxRent], [2, 49.2684, null, 6000]);
    assert.equal(withSearch(DEFAULTS, { place: "43.65, -79.38" }).lat, DEFAULTS.lat); // Toronto
    assert.ok(covers(DEFAULTS, withSearch(DEFAULTS, { minBeds: 4, maxRent: 5000, radiusKm: 2 })));
    for (const s of [{ minBeds: 2 }, { maxRent: 7000 }, { radiusKm: 8 }, { place: "Kitsilano" }, { moveIn: null }, { moveIn: "2027-03-01" }]) assert.ok(!covers(DEFAULTS, withSearch(DEFAULTS, s)));
  });
});

describe("what the words say", () => {
  const free = text => freeFrom(text, "2026-12-30");
  test("when it's free", () => {
    for (const now of ["house | Available now", "13.Available：Now", "Available: NOW!", "* Available immediately", "AVAILABLE NOW OR JANUARY"]) assert.equal(free(now), "2026-12-30");
    assert.equal(free("Availability: Jan 1st"), "2027-01-01");
    assert.equal(free("Status: Available February 1, 2027"), "2027-02-01");
    assert.equal(free("AVAILABLE: FEBRUARY 15"), "2027-02-15");
    assert.equal(free("Available: Jan 2027"), "2027-01-01");
    for (const none of ["Rarely available, custom-built", "Preferred move-in date and", "available upon request", "move-in fee of $300", "Available marble counters", "availability may change"]) assert.equal(free(none), null);
  });
  test("only for a while", () => {
    const short = (title, body = "") => shortTerm(title, body, "2026-12-30");
    for (const yes of ["TO AUG 31 2027 ONLY | House", "NO LONG-TERM LEASE OFFERED", "Short term only", "limited-term rental", "6 months only", "Lovely sublet in Kits", "fixed term until June 30"]) assert.ok(short(yes), yes);
    for (const no of ["house", "one year fixed term and month to month after", "long/short term", "lease term: minimum 1 year"]) assert.ok(!short(no), no);
    assert.ok(!short("house", "NO SUBLETTING or any short term rental (ie. Airbnb)\nNo subletting / Airbnb / short term rentals etc.\nsuite that you can rent out / sublet\nfixed term until Dec 31, 2027"));
  });
});

describe("best picks", () => {
  const h = (price, km, sqft, features = [], beds = 3) => ({ price, km, sqft, features, beds });
  const others = [h(3000, 1, 2400, ["laundry", "parking"]), h(4800, 2, 1500), h(5000, 3, null, ["laundry"]), h(5000, 4, 1200), h(5200, 4.5, 1000), h(5900, 4.8, 1100), h(5500, 2.5, null, [], 7)];
  const all = ["rent", "close", "space", "extras"];
  test("a tick for each thing it does better on than most", () => {
    const compare = comparer(others, all);
    assert.deepEqual(compare(others[0]), { usual: 5000, ticks: all });
    assert.deepEqual(compare(others[1]).ticks, ["close"]); // rent is about the usual
    assert.deepEqual(compare(others[2]).ticks, []); // one extra, and no size given
  });
  test("a size there are few of has no usual rent", () => {
    assert.deepEqual(comparer(others, all)(others[6]), { usual: null, ticks: [] });
  });
  test("only what I said matters gets a tick, and one home alone has nothing to beat", () => {
    assert.deepEqual(comparer(others, ["close"])(others[0]).ticks, ["close"]);
    assert.deepEqual(comparer([others[3]], all)(others[3]).ticks, []);
    assert.deepEqual(comparer([], all)(others[3]).ticks, []);
  });
});

describe("what the page shows", () => {
  const h = (id, part) => ({ id, price: 5000, beds: 3, km: 2, sqft: null, ticks: [], hood: "Kitsilano", firstSeen: "2027-01-01", isNew: false, gone: false, availableOn: null, features: [], mark: null, ...part });
  const homes = [h(1, { ticks: ["rent"], availableOn: "2026-12-01" }), h(2, { availableOn: "2027-01-15", features: ["parking"], price: 3500, beds: 4, sqft: 1500 }), h(3, { hood: "Fairview", isNew: true, mark: "saved" }), h(4, { mark: "hidden" })];
  const ids = query => homesIn(homes, readView(new URLSearchParams(query)), { today: "2026-12-30", picks: 1 }).map(x => x.id);
  test("tabs, filters and sorts", () => {
    assert.deepEqual(ids(""), [1]);
    assert.deepEqual(ids("tab=all"), [1, 2, 3]);
    assert.deepEqual(ids("tab=hidden"), [4]);
    assert.deepEqual(ids("tab=all&sort=cheapest"), [2, 1, 3]);
    assert.deepEqual(ids("tab=all&area=Fairview&new=1"), [3]);
    assert.deepEqual(ids("tab=all&has=parking"), [2]);
  });
  test("move-in dates: now, by month, or not given", () => {
    assert.deepEqual(ids("tab=all&free=now"), [1]);
    assert.deepEqual(ids("tab=all&free=2027-01"), [2]);
    assert.deepEqual(ids("tab=all&free=now,2027-01&sort=move-in"), [1, 2]);
    assert.deepEqual(ids("tab=all&free=unsaid"), [3]);
    assert.deepEqual(ids("free=2027-01"), [2]); // the best of what's left, not what's left of the best
  });
  test("the address says it all, and nonsense in it is ignored", () => {
    const query = "?beds=2&baths=1.5&max=7000&km=8&by=any&near=West+End&tab=all&sort=closest&free=now,2027-01&area=West+End&has=parking&new=1&map=1&home=7";
    assert.equal(viewQuery(readView(new URLSearchParams(query))), query);
    assert.equal(viewQuery(readView(new URLSearchParams("tab=nope&sort=1&free=soon&has=x&beds=-5&by=2027-99-99&home=x"))), "");
  });
});

describe("places", () => {
  test("names, points and map links", () => {
    assert.deepEqual(findPlace(" false creek "), { lat: 49.2715, lon: -123.119 });
    assert.deepEqual(findPlace("49.25, -123.1"), { lat: 49.25, lon: -123.1 });
    assert.deepEqual(findPlace("https://www.google.com/maps/place/X/@49.1,-123.2,15z/data=!3d49.25!4d-123.1"), { lat: 49.25, lon: -123.1 });
    assert.equal(findPlace("somewhere nice"), null);
    assert.ok(Math.abs(kmBetween({ lat: 49, lon: -123 }, { lat: 50, lon: -123 }) - 111.2) < 0.5);
  });
});

describe("where a home is", () => {
  test("its neighbourhood comes from the point, not the posting", () => {
    assert.equal(neighbourhood({ lat: 49.2684, lon: -123.1683 }), "Kitsilano");
    assert.equal(neighbourhood({ lat: 49.2354, lon: -123.1141 }), "Riley Park");
    assert.equal(neighbourhood({ lat: 49.2258, lon: -122.9995 }), "near Metrotown");
  });
  test("an address is kept, and a repeat of the area isn't", () => {
    assert.equal(addressIn("Vancouver", "Oakridge"), null);
    assert.equal(addressIn("Kitsilano", "Kitsilano"), null);
    assert.equal(addressIn("433 39th Ave W, Riley Park - Little Mountain", "Riley Park"), "433 39th Ave W");
    assert.equal(addressIn("49XX MACDONALD STREET, Vancouver, BC, V6N4J8", "Arbutus Ridge"), "49XX MACDONALD STREET");
  });
  test("which way it is", () => {
    assert.equal(wayFrom(DEFAULTS, { lat: 49.2337, lon: -123.119 }), "south");
    assert.equal(wayFrom(DEFAULTS, { lat: 49.2415, lon: -123.165 }), "southwest");
    assert.equal(wayFrom(DEFAULTS, { lat: 49.2715, lon: -123.2 }), "west");
  });
});

describe("reading the sites", () => {
  test("craigslist's search and a listing", () => {
    const item = { latitude: 49.27, longitude: -123.12, numberOfBedrooms: 3, numberOfBathroomsTotal: 3 };
    const [l] = readCraigslistSearch(`<script id="ld_searchpage_results">${JSON.stringify({ itemListElement: [{ item }] })}</script>
      <li class="cl-static-search-result" title="x"><a href="https://www.craigslist.org/view/d/a-home/abc123"><div class="title">Bright &amp; big</div>
      <div class="price">$4,500</div><div class="location"> Kitsilano </div></a></li>`);
    assert.deepEqual([l.sourceId, l.title, l.price, l.beds, l.area, l.complete], ["abc123", "Bright & big", 4500, 3, "Kitsilano", false]);

    const more = readCraigslistListing(`<span class="attr important"> 3BR / 2.5Ba </span><span class="attr important">1,400ft<sup>2</sup></span>
      <span class="attr important">available jan 1, 2027</span><div class="attr"><span class="valu"><a href="#">w/d in unit</a></span></div>
      <div class="attr"><span class="valu"><a href="#">street parking</a></span></div>
      <script>var imgList = [{"url":"https://images.craigslist.org/a_600x450.jpg"}];</script><section id="postingbody">Hello<br>there</section>`);
    assert.deepEqual(more, {
      beds: 3, baths: 2.5, sqft: 1400, availableOn: "2027-01-01", features: ["laundry"],
      photos: ["https://images.craigslist.org/a_1200x900.jpg"], body: "Hello\nthere", complete: true,
    });
  });
  test("zumper", () => {
    const listing = { listing_id: 7, url: "/x", title: 'a "quoted" } title', lat: 49, lng: -123, min_price: 5000, max_bedrooms: 3, max_all_bathrooms: [2, 1], image_ids: [9], pets: [1], amenity_tags: ["In-Unit Laundry"] };
    const [l] = readZumper(`<script>window.__PRELOADED_STATE__ = ${JSON.stringify({ currentSearch: { listables: { listables: [listing] } } })};window.x = {}</script>`);
    assert.deepEqual([l.price, l.baths, l.features, l.photos], [5000, 2.5, ["laundry", "pets"], ["https://img.zumpercdn.com/9/1280x960"]]);
  });
  test("kijiji", () => {
    const ad = {
      id: "5", title: "t", url: "https://www.kijiji.ca/5", imageUrls: ["https://media.kijiji.ca/a?rule=kijijica-200-jpg"], price: { amount: 480000 },
      location: { name: "Vancouver", address: null, coordinates: { latitude: 49, longitude: -123 } },
      attributes: { all: [{ canonicalName: "numberbathrooms", canonicalValues: ["25"] }, { canonicalName: "dateavailable", canonicalValues: ["2027-01-01T00:00:00Z"] }] },
    };
    const [l] = readKijiji(`<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { __APOLLO_STATE__: { "RealEstateListing:5": ad } } } })}</script>`);
    assert.deepEqual([l.price, l.baths, l.availableOn, l.photos], [4800, 2.5, "2027-01-01", ["https://media.kijiji.ca/a?rule=kijijica-1600-webp"]]);
  });
  test("a page that has changed is an error, not no homes", () => {
    for (const read of [readCraigslistSearch, readCraigslistListing, readZumper, readKijiji]) assert.throws(() => read("<html></html>"), /changed/);
  });
  test("searches carry the settings", () => {
    const q = new URL(craigslistSearch(DEFAULTS)).searchParams;
    assert.deepEqual(["radius", "max_price", "min_bedrooms", "min_bathrooms"].map(k => q.get(k)), ["5", "6000", "3", "3"]);
    assert.deepEqual(zumperSearches(DEFAULTS).map(u => u.split("/").pop()), ["3-beds", "4+beds"]);
  });
});

describe("the page", () => {
  let site, me;
  before(async () => {
    site = await startSite({ FRIEND_KEY: "friend-key" });
    me = await site.owner();
  });
  after(() => site?.stop());

  test("friends can look, and only I can change things", async () => {
    const visitor = site.from("192.0.2.9");
    const link = await visitor("GET", "/friend/friend-key");
    const friend = site.from("192.0.2.10", link.headers.getSetCookie()[0].split(";")[0]);
    for (const who of [visitor, friend]) {
      for (const page of ["/homes/settings", "/money"]) assert.equal((await who("GET", page)).status, 307);
      assert.equal((await who("PUT", "/api/homes/settings", DEFAULTS)).status, 401);
      assert.equal((await who("POST", "/api/homes/check")).status, 401);
      assert.equal((await who("PATCH", "/api/homes/listings", { ids: [1], mark: "saved" })).status, 401);
    }
    for (const page of ["/homes", "/wiki"]) {
      assert.equal((await visitor("GET", page)).status, 307);
      const seen = (await friend("GET", page)).bytes.toString();
      assert.doesNotMatch(seen, /friend-key|check now|>hide<|href="\/homes\/settings"/);
      assert.match((await me("GET", page)).bytes.toString(), /friend link/);
    }
    assert.match((await friend("GET", "/wiki")).bytes.toString(), /<fieldset[^>]*disabled/);
    assert.equal((await friend("POST", "/api/wiki/rewrite", { text: "x" })).status, 401);
  });
  test("friends see where I'm searching from", async () => {
    const link = await me("GET", "/friend/friend-key");
    const friend = site.from("192.0.2.11", link.headers.getSetCookie()[0].split(";")[0]);
    await me("PUT", "/api/homes/settings", { ...DEFAULTS, place: "49.2612, -123.1139" });
    assert.match((await friend("GET", "/homes")).bytes.toString(), /<option[^>]*>49\.2612, -123\.1139</);
  });
  test("a friend's own search changes nothing for me", async () => {
    const link = await me("GET", "/friend/friend-key");
    const friend = site.from("192.0.2.12", link.headers.getSetCookie()[0].split(";")[0]);
    await me("PUT", "/api/homes/settings", DEFAULTS);
    const seen = (await friend("GET", "/homes?beds=1&near=Yaletown")).bytes.toString();
    assert.match(seen, /only you see this search/);
    assert.match(seen, /looking for more/);
    assert.doesNotMatch(seen, /make this the usual one/);
    assert.doesNotMatch((await me("GET", "/homes")).bytes.toString(), /only you see this search/);
  });
  test("settings are checked and kept", async () => {
    const put = part => me("PUT", "/api/homes/settings", { ...DEFAULTS, ...part });
    assert.equal((await put({ place: "nowhere at all" })).status, 400);
    assert.equal((await put({ place: "43.65, -79.38" })).status, 400);
    assert.equal((await put({ minRent: 7000 })).status, 400);
    assert.equal((await put({ bestBy: [] })).status, 400);
    assert.equal((await put({ must: ["pets"], avoid: ["pets"] })).status, 400);
    const { status, json } = await put({ place: "Kitsilano", maxRent: "5500", everyMinutes: 1, hideWords: [" basement ", ""] });
    assert.equal(status, 200);
    assert.deepEqual([json.lat, json.maxRent, json.everyMinutes, json.hideWords], [49.2684, 5500, 15, ["basement"]]);
    assert.match((await me("GET", "/homes")).bytes.toString(), /Kitsilano/);
  });
});
