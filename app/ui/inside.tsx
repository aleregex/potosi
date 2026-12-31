"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Whether the page is an account's: one that whoever has no account is taken away from. */
const InsideContext = createContext(false);

export const useInside = (): boolean => useContext(InsideContext);

/** Around the pages of an account, in their layout: app/[lang]/(first)/(inside). */
export const Inside = ({ children }: { children: ReactNode }) => <InsideContext.Provider value>{children}</InsideContext.Provider>;
