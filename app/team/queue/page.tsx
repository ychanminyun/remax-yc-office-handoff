import QueuePage from "../../(workspace)/queue/page";
import { OfficeProvider } from "../../../workspace/store";

export default function TeamQueuePage() {
  return <OfficeProvider runMockWorker={false}><QueuePage teamView/></OfficeProvider>;
}
