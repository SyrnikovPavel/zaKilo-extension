import { BaseParser } from "@/core/BaseParser";
import { LentaStrategy } from "@/strategies";
import { afterEach, describe, expect, it } from "vitest";
import { loadAllTestCards, loadTestCard } from "../__test_data__/loadTestData";

const unitPrice = '[data-testid="unit-price"]';
const productPrice = '[automation-id="product-price"]';

const realCards: { name: string; html: string; expectedParsedPrice: number; expectedUnitPrice: string }[] =
  loadAllTestCards("lenta");

function priceDigits(rubles: string, kopecks: string): string {
  return `<lui-view-price><div class="view-price-main">
    <span automation-id="view-price-rubles">${rubles}</span><span automation-id="view-price-kopecks">${kopecks}</span>
  </div></lui-view-price>`;
}

function priceBlock(mainPrice = priceDigits("99", "99")): string {
  return `<lu-product-card-price><lu-price-with-badge>
    <div automation-id="product-price" class="product-price">
      ${mainPrice && `<span automation-id="product-main-price" class="main-price">${mainPrice}</span>`}
      <div automation-id="product-old-price" class="old-price-product">
        ${priceDigits("149", "99")}
        <span automation-id="product-discount-badge">-33%</span>
      </div>
    </div>
  </lu-price-with-badge></lu-product-card-price>`;
}

function catalogCard(name: string, pack: string, mainPrice?: string, extra = ""): string {
  return `<div class="product-card" automation-id="productCard">
    <div class="lu-product-card-name" title="${name}">
      <span automation-id="product-names">${name.split(",")[0]}</span>
      ${pack && `<span class="card-name_package">${pack}</span>`}
    </div>
    ${priceBlock(mainPrice)}
    ${extra}
  </div>`;
}

function positionPrice(label: string): string {
  return `<div class="product-position-price"><lu-price-with-kopecks>
    <span class="price">${label}</span>
  </lu-price-with-kopecks></div>`;
}

function desktopProduct(mainPrice?: string): string {
  return `<lu-product-page-desktop automation-id="product-details-desktop-info">
    <h1 automation-id="product-page-name-title">Молоко <span class="product-package">950г</span></h1>
    ${catalogCard("Рекомендация", "500г", priceDigits("50", "00"))}
    <section class="add-to-cart-block">
      <div class="product-card-price-wrapper">${priceBlock(mainPrice)}</div>
    </section>
  </lu-product-page-desktop>`;
}

function mobilePricePanel(mainPrice?: string): string {
  return `<lu-detail-card-price-block-mobile>
    <div automation-id="product-price-mobile-block"><div class="left-column">${priceBlock(mainPrice)}</div></div>
  </lu-detail-card-price-block-mobile>`;
}

describe("LentaStrategy via BaseParser.runAll", () => {
  const strategy = new LentaStrategy();
  const parser = new BaseParser(strategy);

  afterEach(() => {
    document.body.replaceChildren();
  });

  it.each(realCards)("renders $name from the Lenta fixture", ({ html, expectedParsedPrice, expectedUnitPrice }) => {
    document.body.innerHTML = html;
    const card = document.querySelector<HTMLElement>(strategy.getCardSelector())!;

    parser.runAll("fixture");

    expect(card?.querySelector(unitPrice)?.textContent).toBe(expectedUnitPrice);
    expect(strategy.parsePrice(card)).toBe(expectedParsedPrice);
    expect(document.querySelectorAll(unitPrice)).toHaveLength(1);
  });

  it.each(["кг", "1 кг."])("uses a basket price for %s without dividing by the package weight", (basis) => {
    document.body.innerHTML = loadTestCard("lenta", "basket-discounted-multiple").html;
    const price = document.querySelector(".price-per-unit")!;
    price.textContent = `1\u202f234,56 ₽ за ${basis}`;
    parser.runAll("test");

    const badge = document.querySelector(unitPrice);
    expect(badge?.textContent).toBe("1235\u2009₽/1 кг");
    expect(price.nextElementSibling).toBe(badge);

    price.remove();
    parser.runAll("test");
    expect(document.querySelector(unitPrice)).toBeNull();
  });

  it("does not assume the package weight when the basket price basis is unknown", () => {
    document.body.innerHTML = loadTestCard("lenta", "basket-discounted-multiple").html;
    document.querySelector(".price-per-unit")!.textContent = "243,99 ₽ за порцию";
    parser.runAll("test");

    expect(document.querySelector(unitPrice)?.textContent).toBe("Нет инф.");
  });

  it.each([false, true])("places the desktop price below the availability with counter=%s", (counter) => {
    document.body.innerHTML = counter ? loadTestCard("lenta", "product-desktop-in-basket").html : desktopProduct();
    if (!counter) {
      const section = document.querySelector(".add-to-cart-block")!;
      const panel = document.createElement("lu-detail-card-price-block");
      section.replaceWith(panel);
      panel.append(section);
    }
    const panel = document.querySelector("lu-detail-card-price-block")!;
    const stock = document.createElement("lu-availability-product-detail");
    stock.textContent = "В наличии 15 шт";
    panel.after(stock);
    parser.runAll("test");

    expect(stock.nextElementSibling?.matches(unitPrice)).toBe(true);
    expect(stock.nextElementSibling?.textContent).toBe(counter ? "610\u2009₽/1 кг" : "105\u2009₽/1 кг");
  });

  it.each(["lu-cart-page", "main"])("stretches every card in the same carousel in %s", (parent) => {
    const inBasket = loadTestCard("lenta", "catalog-in-basket").html;
    const slide = (html: string) => `<div class="slider-item"><div class="product-slide">
      <lu-product-card-slot><lu-product-slider-card>${html}</lu-product-slider-card></lu-product-card-slot>
    </div></div>`;
    const noPrice = catalogCard("Товар без цены", "", "");
    const slider = `<lu-products-slider-wrapper><div class="slider-block"><lu-products-slider>
      <div class="slider-content">${slide(inBasket)}${slide(noPrice)}</div>
    </lu-products-slider></div></lu-products-slider-wrapper>`;
    document.body.innerHTML = `<${parent}><lu-recommended-products>${slider}</lu-recommended-products></${parent}>
      <lu-products-slider-wrapper><div class="slider-block"><lu-products-slider>
        <div class="slider-content">${slide(noPrice)}</div>
      </lu-products-slider></div></lu-products-slider-wrapper>
      ${inBasket}`;
    parser.runAll("test");

    const [carousel, other] = document.querySelectorAll<HTMLElement>("lu-products-slider-wrapper");
    expect(carousel.style.maxHeight).toBe("none");
    expect(carousel.querySelector<HTMLElement>(".slider-block")?.style.height).toBe("auto");
    const track = carousel.querySelector(".slider-content")!;
    expect(getComputedStyle(track).alignItems).toBe("stretch");
    expect([...track.querySelectorAll(".slider-item, .product-slide, lu-product-card-slot, lu-product-slider-card")]
      .map((el) => getComputedStyle(el).display)).toEqual(Array(8).fill("flex"));
    expect([...track.querySelectorAll(".product-card")].map((el) => getComputedStyle(el).height)).toEqual(["auto", "auto"]);
    expect(track.querySelectorAll(unitPrice)).toHaveLength(1);
    expect(carousel.querySelector<HTMLElement>("lu-products-slider")?.style.overflow).toBe("");
    expect(other.style.maxHeight).toBe("");
    expect(getComputedStyle(other.querySelector(".slider-item")!).display).toBe("block");
    expect(document.querySelector<HTMLElement>("body > .product-card")?.style.height).toBe("");
  });

  it("keeps the catalog badge below the stock when the counter replaces the main price", () => {
    document.body.innerHTML = loadTestCard("lenta", "catalog-in-basket").html;
    const footer = document.querySelector("lu-product-card-footer")!;
    const counter = footer.querySelector("lu-card-product-counter")!;
    const main = document.createElement("div");
    main.innerHTML = priceBlock(priceDigits("234", "59"));
    footer.prepend(main);
    counter.remove();
    parser.runAll("test");
    const badge = footer.lastElementChild;
    expect(badge?.textContent).toBe("469\u2009₽/1 кг");

    main.replaceWith(counter);
    parser.runAll("test");
    expect(footer.lastElementChild).toBe(badge);
    expect(footer.querySelectorAll(unitPrice)).toHaveLength(1);
    expect(footer.lastElementChild?.previousElementSibling?.textContent).toBe("до 17 шт");

    counter.replaceWith(main);
    parser.runAll("test");
    expect(footer.lastElementChild).toBe(badge);
    expect(badge?.textContent).toBe("469\u2009₽/1 кг");
  });

  it("parses the separate rubles and kopecks without joining their text", () => {
    document.body.innerHTML = catalogCard("Молоко", "950г");
    const card = document.body.firstElementChild as HTMLElement;

    expect(strategy.parsePrice(card)).toBe(99.99);
  });

  it("uses 99.99 as the current price in a catalog card without a lu-product-card wrapper", () => {
    document.body.innerHTML = catalogCard("Молоко", "950г");
    const card = document.body.firstElementChild as HTMLElement;

    parser.runAll("test");

    const badge = document.querySelector<HTMLElement>(unitPrice);
    expect(badge?.textContent).toBe("105\u2009₽/1 кг");
    expect(card.querySelector(productPrice)?.nextElementSibling).toBe(badge);
    expect(badge?.style.backgroundColor).toBe("rgb(230, 245, 239)");

    const observer = new MutationObserver(() => {});
    observer.observe(card, { subtree: true, childList: true, attributes: true, characterData: true });
    parser.runAll("test");
    const mutations = observer.takeRecords();
    observer.disconnect();

    expect(document.querySelectorAll(unitPrice)).toHaveLength(1);
    expect(document.querySelector(unitPrice)).toBe(badge);
    expect(mutations).toHaveLength(0);
  });

  it("recalculates the existing badge when the product price changes", () => {
    document.body.innerHTML = catalogCard("Молоко", "950г", priceDigits("189", "99"));
    parser.runAll("test");
    const badge = document.querySelector(unitPrice);
    expect(badge?.textContent).toBe("200\u2009₽/1 кг");

    document.querySelector('[automation-id="product-main-price"] [automation-id="view-price-rubles"]')!.textContent =
      "289";
    parser.runAll("test");

    expect(badge?.textContent).toBe("305\u2009₽/1 кг");
    expect(document.querySelector(unitPrice)).toBe(badge);
  });

  it("updates the existing no-info badge when the weight arrives", () => {
    document.body.innerHTML = catalogCard("Молоко", "");
    parser.runAll("test");
    const badge = document.querySelector<HTMLElement>(unitPrice);
    expect(badge?.textContent).toBe("Нет инф.");

    document
      .querySelector(".lu-product-card-name")!
      .insertAdjacentHTML("beforeend", '<span class="card-name_package">950г</span>');
    parser.runAll("test");

    expect(badge?.textContent).toBe("105\u2009₽/1 кг");
    expect(badge?.style.backgroundColor).toBe("rgb(230, 245, 239)");
    expect(document.querySelector(unitPrice)).toBe(badge);
  });

  it("moves the same product badge around a new neighbor without duplicating it or touching the recommendation", () => {
    document.body.innerHTML = desktopProduct();
    const purchase = document.querySelector(".add-to-cart-block")!;
    const recommendation = document.querySelector(".product-card")!;
    parser.runAll("test");
    const badge = purchase.querySelector(unitPrice);
    const recommendedBadge = recommendation.querySelector(unitPrice);
    const block = purchase.querySelector(productPrice)!;
    expect(block.nextElementSibling).toBe(badge);

    const neighbor = document.createElement("span");
    block.after(neighbor);
    parser.runAll("test");

    expect(purchase.querySelectorAll(unitPrice)).toHaveLength(1);
    expect(block.nextElementSibling).toBe(badge);
    expect(badge?.nextElementSibling).toBe(neighbor);
    expect(recommendation.querySelector(unitPrice)).toBe(recommendedBadge);
  });

  it.each([
    ["removed", '[automation-id="product-price"]'],
    ["incomplete", '[automation-id="product-main-price"] [automation-id="view-price-rubles"]'],
    ["missing kopecks", '[automation-id="product-main-price"] [automation-id="view-price-kopecks"]'],
  ])("removes the stale badge when the current price is %s", (_state, removedSelector) => {
    document.body.innerHTML = desktopProduct();
    parser.runAll("test");
    const purchase = document.querySelector(".add-to-cart-block")!;
    const recommendation = document.querySelector(".product-card")!;
    const recommendedBadge = recommendation.querySelector(unitPrice);
    expect(purchase.querySelector(unitPrice)?.textContent).toBe("105\u2009₽/1 кг");

    purchase.querySelector(removedSelector)!.remove();
    parser.runAll("test");

    expect(purchase.querySelector(unitPrice)).toBeNull();
    expect(recommendation.querySelector(unitPrice)).toBe(recommendedBadge);
  });

  it.each(["1\u00a0234", "1\u202f234", "1234", "1 234"])("reads the entire ruble amount %s", (rubles) => {
    document.body.innerHTML = catalogCard("Товар", "1 кг", priceDigits(rubles, "99"));

    parser.runAll("test");

    expect(document.querySelector(unitPrice)?.textContent).toBe("1235\u2009₽/1 кг");
  });

  it("uses zero kopecks when the existing field is empty", () => {
    document.body.innerHTML = catalogCard("Мандарины", "0.5 кг", priceDigits("79", ""));

    parser.runAll("test");

    expect(document.querySelector(unitPrice)?.textContent).toBe("158\u2009₽/1 кг");
  });

  it("reads a package weight with a thin thousands separator as one number", () => {
    document.body.innerHTML = catalogCard("Товар", "1\u2009500 г", priceDigits("189", "99"));

    parser.runAll("test");

    expect(document.querySelector(unitPrice)?.textContent).toBe("127\u2009₽/1 кг");
  });

  it("does not mistake the first letter of «листов» for liters", () => {
    document.body.innerHTML = catalogCard("Салфетки бумажные 12 листов", "", priceDigits("189", "99"));

    parser.runAll("test");

    expect(document.querySelector(unitPrice)?.textContent).toBe("Нет инф.");
  });

  it.each([
    ["03", "80 г", "125\u2009₽/1 кг"],
    ["04", "80 г", "126\u2009₽/1 кг"],
    ["04", "80.00000000000001 г", "125\u2009₽/1 кг"],
  ])("rounds 10.%s for %s near the half-ruble boundary", (kopecks, pack, expected) => {
    document.body.innerHTML = catalogCard("Товар", pack, priceDigits("10", kopecks));

    parser.runAll("test");

    expect(document.querySelector(unitPrice)?.textContent).toBe(expected);
  });

  it.each([
    ["Багет, 300г", "", "54", "99", "183\u2009₽/1 кг"],
    ["Молоко", "1750г", "179", "99", "103\u2009₽/1 кг"],
    ["Молоко", "800мл", "32", "99", "41\u2009₽/1 л"],
    ["Чеснок", "1 кг", "319", "99", "320\u2009₽/1 кг"],
    ["Филе", "0.5 кг", "197", "50", "395\u2009₽/1 кг"],
    ["Ролики", "1 шт", "1\u00a0599", "99", "1600\u2009₽/1 шт"],
    ["Напиток", "1.5L", "53", "99", "36\u2009₽/1 л"],
    ["Лампа", "1.5Lumen", "53", "99", "Нет инф."],
    ["Десерт", "4*100Г", "207", "99", "520\u2009₽/1 кг"],
    ["Десерт", "2*100г", "73", "99", "370\u2009₽/1 кг"],
    ["Кофе", "", "389", "99", "Нет инф."],
    ["Пакеты для мусора 60 L, 20 шт", "", "600", "00", "30\u2009₽/1 шт"],
    ["Перчатки хозяйственные, размер 9 L", "", "600", "00", "Нет инф."],
  ])("renders the expected badge for %s (%s)", (name, pack, rubles, kopecks, expected) => {
    document.body.innerHTML = `<lu-product-card>${catalogCard(name, pack, priceDigits(rubles, kopecks))}</lu-product-card>`;

    parser.runAll("test");

    expect(document.querySelector(unitPrice)?.textContent).toBe(expected);
  });

  it("uses the same card's «Цена за 1 кг» when bananas have no package weight", () => {
    const bananas = catalogCard(
      "Бананы, весовые",
      "",
      priceDigits("163", "99"),
      positionPrice("<span>Цена за 1 кг</span>"),
    );
    document.body.innerHTML = catalogCard("Рекомендации", "", priceDigits("50", "00"), bananas);

    parser.runAll("test");

    const outer = document.body.firstElementChild!;
    expect(outer.querySelector(productPrice)?.nextElementSibling?.textContent).toBe("Нет инф.");
    expect(outer.querySelector(".product-card")?.querySelector(unitPrice)?.textContent).toBe("164\u2009₽/1 кг");
  });

  it.each([
    ["0.5 кг", "347\u2009₽/1 кг"],
    ["", "Нет инф."],
  ])("does not use a precomputed price per kg as weight for package %j", (pack, expected) => {
    const reference = positionPrice('346<span class="kopecks">99</span> ₽ за 1 кг');
    document.body.innerHTML = catalogCard("Бананы", pack, priceDigits("173", "49"), reference);

    parser.runAll("test");

    expect(document.querySelector(unitPrice)?.textContent).toBe(expected);
  });

  it("keeps the catalog badge below the stock notice in the card footer", () => {
    document.body.innerHTML = `<div class="product-card" automation-id="productCard">
      <span automation-id="product-names">Бананы, весовые</span>
      ${positionPrice("Цена за 1 кг")}
      <lu-product-card-footer>
        <div class="product-card-footer-content">${priceBlock(priceDigits("163", "99"))}</div>
      </lu-product-card-footer>
    </div>`;
    const footer = document.querySelector("lu-product-card-footer")!;

    parser.runAll("test");
    const badge = document.querySelector<HTMLElement>(unitPrice);
    expect(badge?.textContent).toBe("164\u2009₽/1 кг");

    footer.insertAdjacentHTML("beforeend", '<div class="max-amount">до 5 кг</div>');
    parser.runAll("test");

    expect(footer.querySelector(".max-amount")?.nextElementSibling).toBe(badge);
    expect(badge?.style.alignSelf).toBe("flex-start");
    expect(document.querySelectorAll(unitPrice)).toHaveLength(1);
  });

  it("uses footer layout when a previously rendered catalog price moves into the footer", () => {
    document.body.innerHTML = catalogCard("Товар", "1 кг");
    const card = document.body.firstElementChild!;
    const price = card.querySelector("lu-product-card-price")!;
    parser.runAll("test");
    const badge = card.querySelector<HTMLElement>(unitPrice);

    const footer = document.createElement("lu-product-card-footer");
    card.append(footer);
    footer.append(price);
    parser.runAll("test");

    expect(footer.lastElementChild).toBe(badge);
    expect(badge?.style.alignSelf).toBe("flex-start");
    expect(badge?.style.order).toBe("1");
  });

  it("ignores an old anchor card", () => {
    document.body.innerHTML = `<a class="product-card" automation-id="productCard">
      <span automation-id="product-names">Молоко</span><span class="card-name_package">950г</span>
      <div class="product-price" automation-id="product-price"><span class="main-price">99,99 ₽</span></div>
    </a>`;

    parser.runAll("test");

    expect(document.querySelector(unitPrice)).toBeNull();
  });

  it.each([
    ["missing", ""],
    ["invalid", priceDigits("99", "неизвестно")],
  ])("does not substitute a crossed-out or recommendation price when the current price is %s", (_case, mainPrice) => {
    document.body.innerHTML = catalogCard("Молоко", "950г", mainPrice, catalogCard("Рекомендация", "1 кг"));
    const card = document.body.firstElementChild!;

    parser.runAll("test");

    expect(card.querySelector(productPrice)?.nextElementSibling).toBeNull();
    expect(card.querySelector(".product-card")?.querySelector(unitPrice)?.textContent).toBe("100\u2009₽/1 кг");
    expect(document.querySelectorAll(unitPrice)).toHaveLength(1);
  });

  it("renders 105 ₽/kg beside the main desktop product price and handles the recommendation separately", () => {
    document.body.innerHTML = desktopProduct();
    const recommendation = document.querySelector(".product-card")!;
    const purchase = document.querySelector(".add-to-cart-block")!;
    // A recommendation can already have its own badge when the main product price arrives.
    const currentPrice = purchase.querySelector('[automation-id="product-main-price"]')!;
    const priceParent = currentPrice.parentElement!;
    currentPrice.remove();
    parser.runAll("test");
    expect(purchase.querySelector(unitPrice)).toBeNull();
    priceParent.prepend(currentPrice);

    parser.runAll("test");

    const badge = purchase.querySelector(unitPrice);
    expect(badge?.textContent).toBe("105\u2009₽/1 кг");
    expect(priceParent.nextElementSibling).toBe(badge);
    expect(recommendation.querySelector(unitPrice)?.textContent).toBe("100\u2009₽/1 кг");
  });

  it.each([
    ["desktop", "product-main-price", "164\u2009₽/1 кг"],
    ["desktop", "product-old-price", "Нет инф."],
    ["mobile", "product-main-price", "164\u2009₽/1 кг"],
    ["mobile", "product-old-price", "Нет инф."],
  ])("only uses the per-kg suffix on the current %s product price (%s)", (layout, suffixParent, expected) => {
    const price = priceDigits("163", "99");
    document.body.innerHTML = layout === "desktop" ? desktopProduct(price) : `
      <div class="site-main">
        <lu-product-page-mobile><h1 automation-id="product-page-name-title"></h1></lu-product-page-mobile>
        ${mobilePricePanel(price)}
      </div>`;
    document.querySelector("h1")!.textContent = "Бананы, весовые";
    const purchase = document.querySelector(".add-to-cart-block, lu-detail-card-price-block-mobile")!;
    purchase
      .querySelector(`[automation-id="${suffixParent}"]`)!
      .insertAdjacentHTML("beforeend", '<span class="main-price-net">/ кг</span>');

    parser.runAll("test");

    expect(purchase.querySelector(unitPrice)?.textContent).toBe(expected);
  });

  it("uses the mobile price panel and product details from the same site-main", () => {
    document.body.innerHTML = `
      <div class="site-main"><lu-product-page-mobile>
        <h1 automation-id="product-page-name-title">Другой товар <span class="product-package">500г</span></h1>
      </lu-product-page-mobile></div>
      <div class="site-main">
        <lu-product-page><lu-product-page-mobile>
          <h1 automation-id="product-page-name-title">Молоко <span class="product-package">950г</span></h1>
        </lu-product-page-mobile></lu-product-page>
        ${catalogCard("Рекомендация", "1 кг")}
        ${mobilePricePanel()}
      </div>`;
    const panel = document.querySelector("lu-detail-card-price-block-mobile")!;

    parser.runAll("test");

    const badge = panel.querySelector<HTMLElement>(unitPrice);
    expect(badge?.textContent).toBe("105\u2009₽/1 кг");
    expect(panel.querySelector(productPrice)?.nextElementSibling).toBe(badge);
    expect(badge?.style.fontSize).toBe("max(12px, 0.7vw)");
  });

  it.each([
    ["desktop", "product-main-price", "/ 0.5 кг", "42\u2009₽/1 кг", "42\u2009₽/1 кг"],
    ["mobile", "product-main-price", "/ 0.5 кг", "42\u2009₽/1 кг", "42\u2009₽/1 кг"],
    ["desktop", "product-main-price", "/ кг", "21\u2009₽/1 кг", "21\u2009₽/1 кг"],
    ["mobile", "product-main-price", "/ кг", "21\u2009₽/1 кг", "21\u2009₽/1 кг"],
    ["desktop", "product-old-price", "/ 0.5 кг", "Нет инф.", "84\u2009₽/1 кг"],
    ["mobile", "product-main-price", "/ 0.5 кг остаток", "Нет инф.", "84\u2009₽/1 кг"],
  ])("uses only an explicit %s price denominator (%s %s)", (layout, suffixParent, suffix, expected, withPack) => {
    const price = priceDigits("21", "");
    document.body.innerHTML = layout === "desktop" ? desktopProduct(price) : `
      <div class="site-main">
        <lu-product-page-mobile><h1 automation-id="product-page-name-title"></h1></lu-product-page-mobile>
        ${mobilePricePanel(price)}
      </div>`;
    const name = document.querySelector("h1")!;
    name.textContent = "Лук репчатый, весовой";
    const purchase = document.querySelector(".add-to-cart-block, lu-detail-card-price-block-mobile")!;
    purchase.querySelector(`[automation-id="${suffixParent}"]`)!
      .insertAdjacentHTML("beforeend", `<span class="main-price-net">${suffix}</span>`);

    parser.runAll("test");
    expect(purchase.querySelector(unitPrice)?.textContent).toBe(expected);

    name.insertAdjacentHTML("beforeend", '<span class="product-package">250г</span>');
    parser.runAll("test");
    expect(purchase.querySelector(unitPrice)?.textContent).toBe(withPack);
  });

  it("waits for mobile product details if the price panel arrives first", () => {
    document.body.innerHTML = `<div class="site-main">${mobilePricePanel()}</div>`;
    const panel = document.querySelector<HTMLElement>("lu-detail-card-price-block-mobile")!;

    parser.tryProcess(panel, "MO");

    expect(panel.querySelector(unitPrice)).toBeNull();
    panel.insertAdjacentHTML(
      "beforebegin",
      `<lu-product-page-mobile>
      <h1 automation-id="product-page-name-title">Молоко <span class="product-package">950г</span></h1>
    </lu-product-page-mobile>`,
    );
    parser.runAll("test");

    expect(panel.querySelector(unitPrice)?.textContent).toBe("105\u2009₽/1 кг");
  });
});
