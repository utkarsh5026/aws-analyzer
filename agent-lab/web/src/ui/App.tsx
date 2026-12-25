import { useCallback, useEffect, useState } from "preact/hooks";
import { type LabOptions, readLab } from "../api";
import { Start } from "./Start";
import { TestPage } from "./TestPage";

/** The test the address names ('#/test/<id>'), '' on the first page. */
const testInAddress = () => decodeURIComponent(/^#\/test\/([^/?]+)/.exec(location.hash)?.[1] ?? "");

function useAddress(): string {
  const [test, setTest] = useState(testInAddress);
  useEffect(() => {
    const moved = () => {
      setTest(testInAddress());
      scrollTo(0, 0);
    };
    addEventListener("hashchange", moved);
    return () => removeEventListener("hashchange", moved);
  }, []);
  return test;
}

export function App() {
  const test = useAddress();
  const [lab, setLab] = useState<LabOptions | null>(null);
  const [problem, setProblem] = useState("");
  const refresh = useCallback(() => {
    readLab()
      .then((read) => {
        setLab(read);
        setProblem("");
      })
      .catch((error: Error) => setProblem(error.message));
  }, []);
  useEffect(refresh, [refresh, test]);
  return (
    <>
      <header class="top">
        <a class="wordmark" href="#/">
          Agent Lab
        </a>
        <span class="top-about">Tests aws-analyzer's agent</span>
        {lab && (
          <span class="top-place">
            {lab.is_demo && <b>Made-up account</b>}
            {lab.region}
          </span>
        )}
      </header>
      <main>
        {problem && (
          <p class="trouble" role="alert">
            {problem}
          </p>
        )}
        {test ? <TestPage key={test} id={test} /> : lab && <Start lab={lab} onLab={setLab} />}
      </main>
    </>
  );
}
