/** What the app and its route agree on about refreshing the price sources. See services/prices. */
import type { PriceInfo } from "./client";
import { HOUR } from "./params";

/** The route that refreshes them. It takes no input at all. */
export const PRICE_REFRESH_PATH = "/api/prices";
/** A source's reading older than this is asked to be refreshed. The contract drops it at two hours. */
export const REFRESH_AFTER_SECS = HOUR;
/** The page with the last recorded loan, offered while there is no price for a new one. */
export const RECORDED_LOAN_PATH = "/proof";

/** When the oldest reading was made. 0 when a source has none. */
export const oldestReading = ({ oracles }: PriceInfo): number => Math.min(...oracles.map(({ timestamp }) => timestamp));

export const needsRefresh = (price: PriceInfo): boolean => price.now - oldestReading(price) > REFRESH_AFTER_SECS;
