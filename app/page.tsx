import { redirect } from "next/navigation";
import Street from "./street/street";

type Search = Record<string,string|string[]|undefined>;
export default async function Landing({ searchParams }: {searchParams:Promise<Search>}) {
  const params=await searchParams;
  // Keep saved links to the previous workspace home working.
  if (["officeTeam","view","talk"].some(key=>typeof params[key]==="string")) {
    const query=new URLSearchParams();
    for(const [key,value] of Object.entries(params)) if(typeof value==="string")query.set(key,value);
    redirect("/hq?"+query);
  }
  if (params.building === "studios") redirect("/?building=exchange");
  const building=typeof params.building==="string" ? params.building : null;
  return <Street key={building??"street"} building={building}/>;
}
