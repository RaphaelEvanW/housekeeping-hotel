import { GlobalHistoryView } from "./history-view";

export default function Loading() {
  return <GlobalHistoryView state={{ status: "loading" }} />;
}
