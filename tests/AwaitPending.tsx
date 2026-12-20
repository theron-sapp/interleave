import {useEffect} from "react";
export default function AwaitPending(){
  useEffect(()=>{void (async()=>{await new Promise<void>(()=>{});})();},[]);
  return <p>Waiting for an external event</p>;
}
