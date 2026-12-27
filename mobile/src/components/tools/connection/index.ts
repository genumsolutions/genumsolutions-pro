// The U-68 connection model — pure decisions, no I/O, no React.
// Design doc: the U-68 control-panel connection rebuild plan — NOT in the
// repo. These modules are the surviving record of those decisions.
export * from "./methods";
export * from "./routerList";
export * from "./commands";
export * from "./dial";
export * from "./setupKinds";

// The UI. Exported from here so a screen imports ONE thing; it is kept out of
// the pure modules so nothing in the model can reach for React.
export {
  ConnectionSection,
  type ConnectionSectionProps,
} from "./ConnectionSection";
export { ConnectivityTab, type ConnectivityTabProps } from "./ConnectivityTab";
export {
  ActionButton,
  ConnectionCard,
  InlineMessage,
  type CardTone,
} from "./ConnectionCard";
export * from "./discovery";
