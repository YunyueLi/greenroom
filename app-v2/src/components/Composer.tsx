import { useEffect } from "react";
import { useComposer } from "./shell/use-composer";
import { useApp } from "./shell/app-context";
import { useCurrentThread } from "../data/chat";
import { ComposerCue } from "./ComposerCue";
import { ComposerView, type ComposerProps } from "./ComposerView";

export function Composer(props: ComposerProps) {
  const controller = useComposer(props.onSent);
  const { askSeed, setAskSeed } = useApp();
  const thread = useCurrentThread();
  const { setVal } = controller;
  useEffect(() => {
    if (!askSeed) return;
    setVal(askSeed);
    setAskSeed("");
  }, [askSeed, setAskSeed, setVal]);
  return (
    <ComposerView
      {...props}
      controller={controller}
      history={(thread?.msgs ?? []).filter((message) => message.role === "user").map((message) => message.text)}
      renderCue={(cueProps) => <ComposerCue {...cueProps} />}
    />
  );
}
