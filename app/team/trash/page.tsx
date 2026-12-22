import TrashPage from "../../(workspace)/trash/page";
import { OfficeProvider } from "../../../workspace/store";

export default function TeamTrashPage() {
  return <OfficeProvider runMockWorker={false}><TrashPage teamView/></OfficeProvider>;
}
