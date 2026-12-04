import { ParserStrategy } from "@/core/ParserStrategy";
import { isUnitLabel, type NoneUnitLabel, type UnitLabel } from "@/types/IStrategy";
import { getConvertedUnit, roundNumber } from "@/utils/converters";

const catalogCard = 'div.product-card[automation-id="productCard"]';
const desktopCard = 'lu-product-page-desktop[automation-id="product-details-desktop-info"]';
const mobileCard = "lu-detail-card-price-block-mobile";
const catalogName = '[automation-id="product-names"]';
const productName = 'h1[automation-id="product-page-name-title"]';

export class LentaStrategy extends ParserStrategy {
  constructor() {
    super();
    this.strategyName = "Lenta";
    this.selectors = {
      card: `${catalogCard}, ${desktopCard}, ${mobileCard}`,
      name: `${catalogName}, ${productName}`,
      price: '[automation-id="product-price"] > :is(.main-price, [automation-id="product-main-price"])',
      unitPrice: '[data-testid="unit-price"]',
    };
  }

  private findOwn(cardEl: Element, selector: string): HTMLElement | undefined {
    return Array.from(cardEl.querySelectorAll<HTMLElement>(selector)).find(
      (el) => el.closest(this.selectors.card) === cardEl,
    );
  }

  private findMainPrice(cardEl: Element): Element | undefined {
    const price = this.selectors.price;
    if (cardEl.matches(desktopCard)) {
      return this.findOwn(
        cardEl,
        `.add-to-cart-block > .product-card-price-wrapper > lu-product-card-price > lu-price-with-badge > ${price}`,
      );
    }
    if (cardEl.matches(mobileCard)) {
      return this.findOwn(cardEl, `[automation-id="product-price-mobile-block"] ${price}`);
    }
    return this.findOwn(cardEl, price);
  }

  private findName(cardEl: Element): Element | null | undefined {
    if (cardEl.matches(mobileCard)) {
      return cardEl.closest(".site-main")?.querySelector(`lu-product-page-mobile ${productName}`);
    }
    return this.findOwn(cardEl, cardEl.matches(desktopCard) ? productName : catalogName);
  }

  private findBadge(cardEl: Element): HTMLElement | undefined {
    return this.findOwn(cardEl, this.selectors.unitPrice);
  }

  override shouldProcess(cardEl: HTMLElement): boolean {
    return Boolean((this.findMainPrice(cardEl) && this.findName(cardEl)) || this.findBadge(cardEl));
  }

  override process(cardEl: HTMLElement): void {
    if (!this.findName(cardEl)) {
      this.findBadge(cardEl)?.remove();
      return;
    }

    try {
      super.process(cardEl);
    } catch (error) {
      this.findBadge(cardEl)?.remove();
      throw error;
    }
  }

  private parseWeightText(text: string, exact = false): UnitLabel | null {
    const normalized = text.trim().toLowerCase().replace(/\s+/g, " ");
    const match = normalized.match(/(?<![\d.,])(\d+(?: \d{3})*(?:[.,]\d+)?) *(кг|мл|гр|г|л|шт)(?![\p{L}\p{N}])/u);
    if (!match || (exact && match[0] !== normalized)) return null;

    const amount = Number(match[1].replace(/ /g, "").replace(",", "."));
    if (!Number.isFinite(amount)) return null;
    const converted = getConvertedUnit(amount, match[2]);
    return isUnitLabel(converted) ? converted : null;
  }

  parsePrice(cardEl: HTMLElement): number {
    const priceElement = this.findMainPrice(cardEl);
    if (!priceElement) throw new Error("Элемент цены не найден");

    const rubles = priceElement.querySelector('[automation-id="view-price-rubles"]')?.textContent?.trim() ?? "";
    const kopecks = priceElement.querySelector('[automation-id="view-price-kopecks"]')?.textContent?.trim();
    if (!/^\d+(?:[ \u00a0\u202f]\d{3})*$/.test(rubles) || kopecks === undefined || !/^(?:\d{2})?$/.test(kopecks)) {
      throw new Error("Цена не распознана");
    }
    const price = Number(`${rubles.replace(/\s/g, "")}.${kopecks || "00"}`);
    if (!Number.isFinite(price)) throw new Error("Цена не распознана");
    return price;
  }

  parseQuantity(cardEl: HTMLElement): UnitLabel | NoneUnitLabel {
    const name = this.findName(cardEl);
    const isCatalog = cardEl.matches(catalogCard);
    const pack = isCatalog ? this.findOwn(cardEl, ".card-name_package") : name?.querySelector(".product-package");
    const title = name?.getAttribute("title") || name?.closest(".lu-product-card-name[title]")?.getAttribute("title");
    const quantity =
      this.parseWeightText(pack?.textContent ?? "") ?? this.parseWeightText(title || name?.textContent || "");
    if (quantity) return quantity;

    if (isCatalog) {
      const label = this.findOwn(cardEl, ".product-position-price .price")?.textContent?.trim();
      const pack = label?.match(/^Цена\s+за\s+(.+)$/is)?.[1];
      const providedQuantity = pack ? this.parseWeightText(pack, true) : null;
      if (providedQuantity) return providedQuantity;
    } else if (cardEl.matches(desktopCard)) {
      const suffix = this.findMainPrice(cardEl)?.querySelector(":scope > .main-price-net")?.textContent;
      if (/^\/\s*кг$/i.test(suffix?.trim() ?? "")) return getConvertedUnit(1, "кг");
    }

    return { unitLabel: null, multiplier: null } as NoneUnitLabel;
  }

  renderUnitPrice(cardEl: Element, unitPrice: number, unitLabel: string): void {
    // shortcut: correct one Number step below a half, use decimal arithmetic if finer precision is needed.
    const rounded = roundNumber(unitPrice + (unitPrice * Number.EPSILON) / 2, 0);
    this.renderBadge(cardEl, `${rounded}\u2009₽/${unitLabel}`, "rgb(230, 245, 239)");
  }

  renderNoneUnitPrice(cardEl: Element): void {
    this.renderBadge(cardEl, "Нет инф.", "var(--accent-color,rgba(0, 69, 198, 0.13))");
  }

  private renderBadge(cardEl: Element, text: string, backgroundColor: string): void {
    const priceBlock = this.findMainPrice(cardEl)?.parentElement;
    if (!priceBlock) throw new Error("Блок цены не найден");
    let badge = this.findBadge(cardEl);
    if (!badge) {
      badge = document.createElement("span");
      badge.setAttribute("data-testid", "unit-price");
      Object.assign(badge.style, {
        display: "inline-block",
        marginLeft: "0.4em",
        marginRight: "0.4em",
        color: "rgb(0, 0, 0)",
        padding: "2px",
        borderRadius: "4px",
        fontWeight: "900",
        fontSize: "max(12px, 0.7vw)",
      });
    }
    if (badge.textContent !== text) {
      badge.textContent = text;
      badge.style.backgroundColor = backgroundColor;
    }
    if (priceBlock.nextElementSibling !== badge) priceBlock.after(badge);
  }
}
