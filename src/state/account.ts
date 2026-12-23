import { createContext, useContext } from "react";

/** Opens the global Account & cloud-sync dialog from anywhere in the shell. */
export const AccountModalContext = createContext<{ openAccount: () => void }>({
  openAccount: () => {},
});

export const useAccountModal = () => useContext(AccountModalContext);
