import { BaseParser } from "@/core/BaseParser";
import { OzonStrategy } from "@/strategies";
import { generalCardTest } from "@/strategies/__tests__/generalTest";
import { describe, expect, it } from "vitest";
import { loadAllTestCards } from "../__test_data__/loadTestData";

describe("OzonStrategy", () => {
  const strategy = new OzonStrategy();
  const testCards = loadAllTestCards("ozon");

  const currentCardTest = generalCardTest(strategy);
  testCards.forEach(currentCardTest);

  it.each(["tileGridDesktop", "tileScrollDesktop"])("keeps the badge outside the fixed price row in %s", (widget) => {
    const root = document.createElement("div");
    root.dataset.widget = widget;
    root.innerHTML = `
      <div class="tile-root">
        <div class="tile-info">
          <div class="price-row" style="display: flex; max-height: 24px">
            <div><div style="display: flex; overflow: hidden">
              <span class="tsHeadline500Medium">540 ₽</span><span>1600 ₽</span><span>−66%</span>
            </div></div>
            <button type="button">Действия</button>
          </div>
          <div class="stock">549 ед осталось</div>
          <a><span class="tsBody500Medium">Грецкий Орех Очищенный 500гр</span></a>
        </div>
      </div>`;
    const tile = root.querySelector<HTMLElement>(".tile-root")!;
    const priceRow = tile.querySelector<HTMLElement>(".price-row")!;

    strategy.process(tile);
    strategy.process(tile);

    expect(priceRow.nextElementSibling?.textContent).toBe("1080 ₽ за 1 кг");
    expect(priceRow.nextElementSibling?.nextElementSibling?.className).toBe("stock");
    expect(priceRow.textContent).not.toContain("за 1 кг");
    expect(priceRow.querySelector<HTMLElement>("div")?.style.fontSize).toBe("");
    expect(tile.querySelectorAll(strategy.selectors.unitPrice)).toHaveLength(1);
  });

  it("recalculates the badge when Ozon replaces the price row in an existing tile", () => {
    const tile = document.createElement("div");
    tile.className = "tile-root";
    tile.innerHTML = `<div><span class="tsHeadline500Medium">540 ₽</span></div>
      <a><span class="tsBody500Medium">Грецкий Орех Очищенный 500гр</span></a>`;
    document.body.append(tile);
    try {
      const parser = new BaseParser(strategy);
      parser.runAll("initial");
      const badge = tile.querySelector(strategy.selectors.unitPrice);
      expect(badge?.textContent).toBe("1080 ₽ за 1 кг");

      tile.firstElementChild!.outerHTML = '<div><span class="tsHeadline500Medium">600 ₽</span></div>';
      parser.runAll("interval");

      expect(badge?.textContent).toBe("1200 ₽ за 1 кг");
      expect(tile.querySelectorAll(strategy.selectors.unitPrice)).toHaveLength(1);

      tile.querySelector(".tsHeadline500Medium")?.remove();
      parser.runAll("interval");
      expect(tile.querySelector(strategy.selectors.unitPrice)).toBeNull();
    } finally {
      tile.remove();
    }
  });

  it.each(["webPriceDecreasedCompact", "webAddToCart"])(
    "keeps the product badge before %s after hydration",
    (widget) => {
      const root = document.createElement("div");
      root.innerHTML = `
      <div data-widget="webProductHeading"><h1>Грецкий Орех Очищенный 500гр</h1></div>
      <div data-widget="webSale">
        <div>
          <div class="price-section"><div><div data-widget="webPrice">
            <div><button><span class="tsHeadline600Large">540 ₽</span> С банками</button></div>
            <div><span class="tsHeadline500Medium">600 ₽</span><span>1600 ₽</span> С другими банками</div>
            <div>108 ₽ за 100 гр</div>
          </div></div></div>
          <div class="next-section"><div data-widget="${widget}"></div></div>
        </div>
      </div>`;
      document.body.append(root);
      try {
        const parser = new BaseParser(strategy);
        parser.runAll("server markup");
        const badge = root.querySelector(strategy.selectors.unitPrice);
        expect(badge?.textContent).toBe("1080 ₽ за 1 кг");

        const originalPrice = root.querySelector<HTMLElement>('[data-widget="webPrice"]')!;
        const hydratedPrice = originalPrice.cloneNode(true) as HTMLElement;
        hydratedPrice.removeAttribute("data-widget");
        hydratedPrice.querySelector(strategy.selectors.unitPrice)?.remove();
        originalPrice.replaceWith(hydratedPrice);
        parser.runAll("hydrated markup");

        expect(root.querySelector(strategy.selectors.unitPrice)).toBe(badge);
        expect(badge?.previousElementSibling?.className).toBe("price-section");
        expect(badge?.nextElementSibling?.className).toBe("next-section");
        expect(root.querySelectorAll(strategy.selectors.unitPrice)).toHaveLength(1);
      } finally {
        root.remove();
      }
    },
  );

  it("finds the purchase block even when both Ozon price widget markers disappear", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <div data-widget="webStickyColumn"><div data-widget="webProductHeading"><h1>Грецкий Орех Очищенный 500гр</h1></div></div>
      <div data-widget="webStickyColumn"><div data-widget="webSale"><div>
        <div class="price-section"><div data-widget="webPrice"><span class="tsHeadline600Large">540 ₽</span></div></div>
        <div class="next-section"><div data-widget="webPriceDecreasedCompact">Стало дешевле</div></div>
      </div></div></div>`;
    document.body.append(root);
    try {
      const parser = new BaseParser(strategy);
      parser.runAll("server markup");
      expect(root.querySelectorAll(strategy.selectors.unitPrice)).toHaveLength(1);

      root.querySelector(strategy.selectors.unitPrice)?.remove();
      root.querySelector('[data-widget="webSale"]')?.removeAttribute("data-widget");
      root.querySelector('[data-widget="webPrice"]')?.removeAttribute("data-widget");
      parser.runAll("hydrated column");

      const badge = root.querySelector(strategy.selectors.unitPrice);
      expect(badge?.textContent).toBe("1080 ₽ за 1 кг");
      expect(badge?.previousElementSibling?.className).toBe("price-section");
      expect(badge?.nextElementSibling?.className).toBe("next-section");
      expect(root.querySelectorAll(strategy.selectors.unitPrice)).toHaveLength(1);
    } finally {
      root.remove();
    }
  });

  it("does not use a price from a purchase action when webPrice is missing", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <div data-widget="webProductHeading"><h1>Грецкий Орех Очищенный 500гр</h1></div>
      <div data-widget="webSale"><div>
        <div><span class="tsHeadline500Medium">600 ₽</span></div>
        <div data-widget="webInstallmentPurchase"><span class="tsHeadline600Large">90 ₽</span></div>
      </div></div>`;
    document.body.append(root);
    try {
      const parser = new BaseParser(strategy);
      parser.runAll("hydrated markup without partner-bank price");
      expect(root.querySelector(strategy.selectors.unitPrice)?.textContent).toBe("1200 ₽ за 1 кг");

      root.querySelector('[data-widget="webInstallmentPurchase"]')?.removeAttribute("data-widget");
      parser.runAll("unknown action markup");
      expect(root.querySelector(strategy.selectors.unitPrice)).toBeNull();
    } finally {
      root.remove();
    }
  });

  it("renders under the grey cart price and updates only the affected item", () => {
    const split = document.createElement("div");
    split.dataset.widget = "cartSplit";
    split.innerHTML = `
      <div>Доступны для заказа</div>
      <div><div>
        <div><span class="tsCompact500Medium">Грецкий Орех Очищенный 500гр</span></div>
        <div class="cart-prices">
          <div><div><span class="tsHeadline400Small">540 ₽</span></div></div>
          <div><div><span class="tsBodyAccent300XSmall">600 ₽</span></div></div>
        </div>
        <div><input type="text" class="tsBodyNumeric400Small" value="1"></div>
      </div></div>
      <div><div>
        <div><span class="tsCompact500Medium">Орехи 1 кг</span></div>
        <div class="cart-prices"><div><div><span class="tsHeadline400Small">850 ₽</span></div></div></div>
      </div></div>`;
    const [header, first, second] = split.querySelectorAll<HTMLElement>(":scope > div");
    expect(strategy.shouldProcess(header)).toBe(false);
    expect(first.matches(strategy.getCardSelector())).toBe(true);
    expect(strategy.shouldProcess(first)).toBe(true);
    strategy.process(first);
    strategy.process(second);

    const badge = first.querySelector(strategy.selectors.unitPrice);
    expect(badge?.textContent).toBe("1080 ₽ за 1 кг");
    expect(badge?.parentElement?.className).toBe("cart-prices");
    expect(badge?.previousElementSibling?.textContent).toBe("600 ₽");

    first.querySelector<HTMLInputElement>("input")!.value = "2";
    first.querySelector(".tsHeadline400Small")!.textContent = "1100 ₽";
    expect(strategy.shouldProcess(first)).toBe(true);
    strategy.process(first);

    expect(badge?.textContent).toBe("1100 ₽ за 1 кг");
    expect(first.querySelectorAll(strategy.selectors.unitPrice)).toHaveLength(1);
    expect(second.querySelector(strategy.selectors.unitPrice)?.textContent).toBe("850 ₽ за 1 кг");
  });

  // Titles and prices from access-ozon cardsHTML[3], [6], [14] and full-fixcatalog-ozon cardsHTML[7].
  it.each([
    [
      "Молоко детское Агуша 2,5% 200мл с 8мес, обогащенное витаминами А, С, В1, В2, йодом, 18шт",
      "754 ₽",
      "209 ₽ за 1 л",
    ],
    [
      "Молоко детское ФрутоНяня ультрапастеризованное, м.д.ж. 2,5%, с 8 месяцев, 200 мл х 12 шт",
      "495 ₽",
      "206 ₽ за 1 л",
    ],
    ["Молоко протеиновое безлактозное ультрапастеризованное Bombbar PRO milk, 12 шт х 1л", "2 889 ₽", "241 ₽ за 1 л"],
    ["Молоко Пармалат безлактозное ультрапастеризованное 1.8% 1л, 12шт.", "5 877 ₽", "490 ₽ за 1 л"],
  ])("renders the unit price for %s", (title, price, expected) => {
    const card = document.createElement("div");
    card.innerHTML = `<div><span class="tsHeadline500Medium">${price}</span></div><span class="tsBody500Medium">${title}</span>`;

    strategy.process(card);

    expect(card.querySelector(strategy.selectors.unitPrice)?.textContent).toBe(expected);
  });

  it.each([
    ["Молоко 200млх12шт", "1 л", 1 / 2.4],
    ["Молоко 12ШТ.×0,2л", "1 л", 1 / 2.4],
    ["Молоко для детей с 8 месяцев", null, null],
    ["Молоко, м.д.ж. 2,5%", null, null],
    ["Молоко 2 м.д.ж., 200 мл", "1 л", 5],
    ["Молоко 0,5 л", "1 л", 2],
    ["Молоко ,5 л", "1 л", 2],
    ["Молоко 12 шт х .5 л", "1 л", 1 / 6],
    ["Молоко 200 мл, 12 шт.", "1 л", 1 / 2.4],
    ["Молоко 200 мл 12 шт", "1 л", 5],
    ["Молоко 200 мл, 12 шт в коробке", "1 л", 5],
    ["Молоко 200 мл (12 шт)", "1 л", 5],
    ["Молоко 200 мл, 2,5 шт", "1 л", 5],
    ["Молоко 3,6 л (18 шт х 200 мл)", "1 л", 1 / 3.6],
    ["Молоко 3600 мл (18 шт по 200 мл), 18 шт", "1 л", 1 / 3.6],
    ["Молоко 3600 мл, 18 шт", "1 л", 1 / 3.6],
    ["Молоко 3,6 л, 18 шт", "1 л", 1 / 3.6],
    ["Молоко 1 л (без сахара), 12 шт", "1 л", 1],
    ["Набор стаканов 12 шт", "1 шт", 1 / 12],
    ["Набор стаканов 12 шт.разноцветные", "1 шт", 1 / 12],
    ["Кабель 3 мм, 5 м.", "1 м", 1 / 5],
    ["Кабель 2 метра х 3 шт.", "1 м", 1 / 6],
    ["Накопитель SATA 6 Гбит/с, 500 ГБ", "1 ГБ", 1 / 500],
    ["Накопитель 500 GB", "1 ГБ", 1 / 500],
  ])("parses the quantity for %s", (title, unitLabel, multiplier) => {
    const titleEl = document.createElement("span");
    titleEl.className = "tsBody500Medium";
    titleEl.textContent = title;
    const card = document.createElement("div");
    card.append(titleEl);

    const quantity = strategy.parseQuantity(card);
    expect(quantity.unitLabel).toBe(unitLabel);
    expect(quantity.multiplier).toEqual(multiplier === null ? null : expect.closeTo(multiplier, 10));
  });
});
