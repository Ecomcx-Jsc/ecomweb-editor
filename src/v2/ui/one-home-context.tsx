import { createContext, useContext } from "react";

/** Nơi lưu (ONE_HOME) đã có ô khác lo — bảng thiết lập không vẽ ô cho nó. Mặc định không ẩn gì. */
const NONE: ReadonlySet<string> = new Set();
export const HiddenLocs = createContext<ReadonlySet<string>>(NONE);
export const useHidden = () => { const set = useContext(HiddenLocs); return (loc: string) => set.has(loc); };
