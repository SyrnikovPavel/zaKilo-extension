import { ParserStrategy } from "@/core/ParserStrategy";
import type { NoneUnitLabel, UnitLabel } from "@/types/IStrategy";
import { getConvertedUnit, roundNumber } from "@/utils/converters";

// В названии товара бывают вес, объём, количество штук, метраж и ёмкость накопителя.
// Длинные обозначения ставим раньше коротких: «мл» раньше «м», а «ГБ» раньше «г».
// Дробь должна содержать цифры после разделителя, при этом допустимы записи «0,5 л» и «,5 л».
const quantity = String.raw`(\d+(?:[.,]\d+)?|[.,]\d+)\s*(тб|tb|гб|gb|мб|mb|кг|гр|г|мл|л|шт|метров|метра|метр|м)`;
// Граница не даёт принять часть слова за единицу: «Гбит/с» за ГБ, «мм» за метры,
// а «мес.» или «м.д.ж.» — за метраж. Цифра сразу после единицы тоже не считается границей.
const unitEnd = String.raw`(?![\p{L}\p{N}]|(?<=м)\.\p{L})`;
const quantityPattern = new RegExp(String.raw`${quantity}(?:\.?\s*[xх×*]\s*${quantity})?${unitEnd}`, "iu");
const detailSale = '[data-widget="webSale"]';
const detailColumn = '[data-widget="webStickyColumn"]';
// При обновлении страницы метка webSale может исчезнуть, а родительская колонка остаётся.
// Если есть оба контейнера, обрабатываем колонку один раз, не дублируя вложенный webSale.
export const ozonProductCardSelector = `${detailColumn}, ${detailSale}:not(${detailColumn} *)`;
export const ozonProductHeadingSelector = '[data-widget="webProductHeading"]';
const detailPrice = '[data-widget="webPrice"]';
const cardPrice = '[class*="tsHeadline500Medium"]';
const detailPriceValue = `.tsHeadline600Large, ${cardPrice}`;
export const ozonProductPriceSelector = `${detailPrice}, ${detailPriceValue}`;
const detailActions =
  '[data-widget="webPriceDecreasedCompact"], [data-widget="webInstallmentPurchase"], [data-widget="foundCheaperText"], [data-widget="webAddToCart"]';
const cartRow = '[data-widget="cartSplit"] > div';

export class OzonStrategy extends ParserStrategy {
  constructor() {
    super();
    this.strategyName = "Ozon";
    this.selectors = {
      card: `[class*="tile-root"], ${ozonProductCardSelector}, ${cartRow}`,
      price: cardPrice,
      name: '[class*="tsBody500Medium"]',
      unitPrice: '[data-testid="unit-price"]',
    };
  }

  private getName(cardEl: HTMLElement): Element | null {
    if (cardEl.matches(ozonProductCardSelector)) {
      // В карточке товара заголовок находится отдельно от колонки с ценой и кнопками покупки.
      return cardEl.ownerDocument.querySelector(`${ozonProductHeadingSelector} h1`);
    }

    return cardEl.querySelector(cardEl.matches(cartRow) ? ".tsCompact500Medium" : this.selectors.name);
  }

  private getPrice(cardEl: HTMLElement): Element | null {
    if (cardEl.matches(ozonProductCardSelector)) {
      // После перерисовки Ozon может убрать метку webPrice, хотя сама цена остаётся.
      // Тогда берём сумму только до первого действия, чтобы не принять платёж в рассрочку за цену товара.
      const sale = cardEl.querySelector(detailSale) ?? cardEl;
      const widget = sale.querySelector(detailPrice);
      const actions = widget ? null : sale.querySelector(detailActions);
      if (!widget && !actions) return null;

      const prices = Array.from((widget ?? sale).querySelectorAll(detailPriceValue)).filter(
        (el) =>
          /^\d[\d\s.,]*₽$/.test(el.textContent?.trim() ?? "") &&
          (!actions || el.compareDocumentPosition(actions) === Node.DOCUMENT_POSITION_FOLLOWING),
      );
      // Если доступны обе цены, крупная цена с банками совпадает с основной ценой в каталоге Ozon.
      return prices.find((el) => el.classList.contains("tsHeadline600Large")) ?? prices[0] ?? null;
    }

    return cardEl.querySelector(cardEl.matches(cartRow) ? ".tsHeadline400Small" : this.selectors.price);
  }

  shouldProcess(cardEl: HTMLElement): boolean {
    // Ozon меняет исходную цену отдельно от плашки. Наличие плашки не должно блокировать пересчёт.
    return Boolean((this.getPrice(cardEl) && this.getName(cardEl)) || cardEl.querySelector(this.selectors.unitPrice));
  }

  process(cardEl: HTMLElement): void {
    if (!this.getPrice(cardEl) || !this.getName(cardEl)) {
      cardEl.querySelector(this.selectors.unitPrice)?.remove();
      return;
    }

    super.process(cardEl);
  }

  parsePrice(cardEl: HTMLElement): number {
    const priceString = this.getPrice(cardEl)?.textContent;
    this.log("parsed price text", priceString);
    const num = priceString?.replace(/[^\d,.]/g, "").replace(",", ".") ?? "";
    const v = parseFloat(num);
    if (isNaN(v)) throw new Error("cannot parse price: " + priceString);
    if (!cardEl.matches(cartRow)) return v;

    // В корзине приводим сумму позиции к цене одной упаковки, прежде чем учесть её вес или объём.
    // Серая цена определяет только место плашки, для расчёта берём основную цену позиции.
    const count = Number(cardEl.querySelector<HTMLInputElement>("input.tsBodyNumeric400Small")?.value ?? 1);
    if (!Number.isInteger(count) || count < 1) throw new Error("cannot parse cart quantity");
    return v / count;
  }

  parseQuantity(cardEl: HTMLElement): UnitLabel | NoneUnitLabel {
    const nameText = this.getName(cardEl)?.textContent?.trim() ?? "";
    const match = nameText.match(quantityPattern);
    if (!match) return { unitLabel: null, multiplier: null } as NoneUnitLabel;

    const [matchedText, firstValue, firstUnit, secondValue, secondUnit] = match;
    const value = Number(firstValue.replace(",", "."));
    const unit = firstUnit.toLowerCase();
    const nextUnit = secondUnit?.toLowerCase();

    // Явное «×» связывает характеристики одной упаковки с целым числом упаковок.
    // Поддерживаем оба порядка: «12 шт. × 0,2 л» и «200 мл × 12 шт.». Если указаны
    // только штуки, их число описывает сам товар, а не множитель для веса или объёма.
    if (unit === "шт" && nextUnit && nextUnit !== "шт" && /^\d+$/.test(firstValue)) {
      return getConvertedUnit(value * Number(secondValue.replace(",", ".")), nextUnit);
    }
    if (unit !== "шт" && nextUnit === "шт" && /^\d+$/.test(secondValue)) {
      return getConvertedUnit(value * Number(secondValue), unit);
    }

    // Заголовок заполняет продавец, поэтому запятая не всегда означает мультипак.
    // shortcut: хвост «N шт.» без знака умножения учитываем для ≤1000 мл или короткого «1 л, N шт»,
    // расширять только по подтверждённым карточкам: «3600 мл, 18 шт.» уже содержит общий объём.
    if (!nextUnit && ((unit === "мл" && value <= 1000) || (unit === "л" && value === 1))) {
      const rest = nameText.slice(match.index! + matchedText.length).trimStart();
      const tail = rest.match(/(?<!\d),\s*([1-9]\d*)\s*шт\.?$/iu);
      if (tail && (tail.index === 0 || (unit === "мл" && !quantityPattern.test(rest.slice(0, tail.index))))) {
        return getConvertedUnit(value * Number(tail[1]), unit);
      }
    }

    return getConvertedUnit(value, unit);
  }

  renderUnitPrice(cardEl: HTMLElement, unitPrice: number, unitLabel: string): void {
    this.renderBadge(cardEl, `${roundNumber(unitPrice, 0)}\u2009₽ за ${unitLabel}`, "#00C66A20");
  }

  renderNoneUnitPrice(cardEl: HTMLElement): void {
    this.renderBadge(cardEl, "Нет инф.", "rgba(0, 69, 198, 0.13)");
  }

  private renderBadge(cardEl: HTMLElement, text: string, background: string): void {
    const name = this.getName(cardEl);
    const sale = cardEl.matches(ozonProductCardSelector) ? (cardEl.querySelector(detailSale) ?? cardEl) : null;
    const boundary = sale ? sale.querySelector(detailActions) : name;
    let priceBlock = boundary ? this.getPrice(cardEl)?.closest("div") : sale?.querySelector(detailPrice);
    if (!priceBlock || !name) return;

    // Поднимаемся от суммы до целой строки цен, не захватывая соседний блок названия или действий.
    // В плитках строка цены ограничена по высоте, а на странице товара Ozon заменяет её при перерисовке.
    if (boundary) {
      while (
        priceBlock.parentElement &&
        priceBlock.parentElement !== cardEl &&
        !priceBlock.parentElement.contains(boundary)
      ) {
        priceBlock = priceBlock.parentElement;
      }
    }

    let badge = cardEl.querySelector<HTMLElement>(this.selectors.unitPrice);
    if (!badge) {
      badge = cardEl.ownerDocument.createElement("div");
      badge.dataset.testid = "unit-price";
      Object.assign(badge.style, {
        display: "block",
        width: "fit-content",
        maxWidth: "100%",
        boxSizing: "border-box",
        overflowWrap: "anywhere",
        color: "#000",
        padding: "2px 6px",
        borderRadius: "4px",
        fontWeight: "900",
        fontSize: "12px",
        lineHeight: "16px",
      });
    }
    if (badge.textContent !== text) {
      badge.textContent = text;
      badge.style.background = `var(--accent-color, ${background})`;
    }

    // В корзине плашка остаётся в колонке цен, под серой суммой. В каталоге и на странице
    // товара она идёт отдельной строкой после цен, вне блока, которым управляет Ozon.
    if (cardEl.matches(cartRow) || (boundary && priceBlock.contains(boundary))) {
      if (priceBlock.lastElementChild !== badge) priceBlock.append(badge);
    } else if (priceBlock.nextElementSibling !== badge) {
      priceBlock.after(badge);
    }
  }
}
