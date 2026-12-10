// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, offline, stubFetch } from "../test/fake-server";
import "../test/jsdom-gaps";
import { UploadScreen } from "./UploadScreen";

// The teacher drops in a quiz file, sees plain-language problems or a preview, and creates
// the game. createGame and the image upload are stubbed at fetch.

afterEach(() => vi.unstubAllGlobals());

const validQuiz = {
  schemaVersion: 1,
  title: "Quadratics practice",
  questions: [
    { type: "single", prompt: "Roots of $x^2 - 4$?", answers: [{ text: "$\\pm 2$", correct: true }, { text: "4" }] },
    { type: "true_false", prompt: "A parabola has one vertex.", correct: true, timeLimitSec: 10 },
    { type: "multi", prompt: "Pick the even numbers", points: "double", answers: [{ text: "2", correct: true }, { text: "3" }, { text: "8", correct: true }] },
  ],
};

function renderUpload() {
  const onCreated = vi.fn();
  const onLoggedOut = vi.fn();
  render(<UploadScreen token="host-token" onCreated={onCreated} onLoggedOut={onLoggedOut} />);
  return { onCreated, onLoggedOut };
}

async function chooseFile(name: string, contents: string, type = "application/json") {
  await userEvent.upload(screen.getByLabelText("Choose file"), new File([contents], name, { type }));
}

describe("a bad quiz file", () => {
  it("says the file isn't JSON", async () => {
    renderUpload();
    await chooseFile("lesson.json", "{ title: oops");

    const problems = await screen.findByRole("alert");
    expect(within(problems).getByRole("heading")).toHaveTextContent("lesson.json: 1 problem to fix");
    expect(problems).toHaveTextContent(/File: this is not valid JSON/);
    expect(screen.queryByRole("button", { name: "Create game" })).not.toBeInTheDocument();
  });

  it("lists each problem by question in plain language", async () => {
    renderUpload();
    const broken = {
      schemaVersion: 1,
      title: "Broken",
      questions: [
        { type: "single", prompt: "Two right answers?", answers: [{ text: "a", correct: true }, { text: "b", correct: true }] },
        { type: "single", prompt: "Too few", answers: [{ text: "only", correct: true }] },
      ],
    };
    await chooseFile("broken.json", JSON.stringify(broken));

    const problems = await screen.findByRole("alert");
    expect(within(problems).getByRole("heading")).toHaveTextContent("broken.json: 2 problems to fix");
    const items = within(problems).getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toContain("Question 1: single choice needs exactly one correct answer");
    expect(items.some((line) => line?.startsWith("Question 2"))).toBe(true);
  });

  it("checks pasted JSON too", async () => {
    renderUpload();
    const toggle = screen.getByRole("button", { name: "Paste JSON" });
    await userEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Hide paste box" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Check it" })).toBeDisabled();

    await userEvent.click(screen.getByLabelText("Quiz JSON"));
    await userEvent.paste('{"schemaVersion": 2}');
    await userEvent.click(screen.getByRole("button", { name: "Check it" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Pasted quiz: \d+ problems? to fix/);
  });
});

describe("a valid quiz", () => {
  it("previews every question with its type, time and the correct answers marked", async () => {
    renderUpload();
    await chooseFile("quadratics.json", JSON.stringify(validQuiz));

    expect(await screen.findByRole("heading", { name: "Quadratics practice" })).toBeInTheDocument();
    expect(screen.getByText("3 questions")).toBeInTheDocument();
    const preview = within(screen.getByRole("list", { name: "Preview (only you see the answers)" }));
    expect(preview.getByText("True / false")).toBeInTheDocument();
    expect(preview.getByText("10s")).toBeInTheDocument();
    expect(preview.getByText("double points")).toBeInTheDocument();
    expect(preview.getAllByText("✓ correct")).toHaveLength(4);
  });

  it("labels a no-points question as No points", async () => {
    renderUpload();
    const practice = { ...validQuiz, questions: [{ ...validQuiz.questions[1], points: "none" }] };
    await chooseFile("practice.json", JSON.stringify(practice));
    const preview = within(await screen.findByRole("list", { name: "Preview (only you see the answers)" }));
    expect(preview.getByText("No points")).toBeInTheDocument();
    expect(preview.queryByText("none points")).not.toBeInTheDocument();
  });

  it("creates the game and hands over its code and host key", async () => {
    const fetch = stubFetch((url) => (url.endsWith("/api/games") ? json({ code: "482913", hostKey: "k" }, 201) : json({}, 404)));
    const { onCreated } = renderUpload();
    await chooseFile("quadratics.json", JSON.stringify(validQuiz));
    await userEvent.click(await screen.findByRole("button", { name: "Create game" }));

    expect(onCreated).toHaveBeenCalledWith({ code: "482913", hostKey: "k", title: "Quadratics practice" });
    const [, init] = fetch.mock.calls[0]!;
    expect(init?.headers).toMatchObject({ Authorization: "Bearer host-token" });
  });

  it("shows the server's problems when it rejects the quiz", async () => {
    stubFetch(() => json({ error: "The quiz has problems.", problems: [{ where: "Question 2", message: "prompt is too long" }] }, 400));
    const { onCreated } = renderUpload();
    await chooseFile("quadratics.json", JSON.stringify(validQuiz));
    await userEvent.click(await screen.findByRole("button", { name: "Create game" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The quiz has problems.");
    expect(alert).toHaveTextContent("Question 2: prompt is too long");
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("says when the server can't be reached", async () => {
    stubFetch(offline);
    renderUpload();
    await chooseFile("quadratics.json", JSON.stringify(validQuiz));
    await userEvent.click(await screen.findByRole("button", { name: "Create game" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the game server. Is it running?");
  });

  it("attaches a practice sample's own images and uploads them with the game", async () => {
    const fetch = stubFetch((url) => (url.endsWith("/api/games") ? json({ code: "482913", hostKey: "k" }, 201) : new Response(null, { status: 200 })));
    const { onCreated } = renderUpload();
    await userEvent.click(screen.getByRole("button", { name: "circles-warm-up" }));

    expect(await screen.findByText("✓ circle.svg")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Create game" }));
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalled());
    const upload = fetch.mock.calls.find(([url]) => String(url).endsWith("/api/games/482913/media/circle.svg"));
    expect(upload?.[1]).toMatchObject({ method: "PUT", headers: { "X-Host-Key": "k", "Content-Type": "image/svg+xml" } });
  });

  it("loads a practice sample with one click", async () => {
    renderUpload();
    await userEvent.click(screen.getByRole("button", { name: "smoke-test" }));
    expect(await screen.findByRole("heading", { name: "Smoke test" })).toBeInTheDocument();
  });
});

describe("quiz images", () => {
  const withImage = {
    ...validQuiz,
    questions: [{ ...validQuiz.questions[0], media: { type: "image", src: "circle.png", alt: "A circle on axes" } }],
  };

  it("lists an image the quiz needs as missing until it is attached", async () => {
    renderUpload();
    await chooseFile("circles.json", JSON.stringify(withImage));

    expect(await screen.findByText("missing circle.png")).toBeInTheDocument();
    expect(screen.getByText(/missing images show their alt text/)).toBeInTheDocument();
    await userEvent.upload(await screen.findByLabelText("Attach images"), new File(["png"], "circle.png", { type: "image/png" }));
    expect(screen.getByText("✓ circle.png")).toBeInTheDocument();
  });

  it("creates the game but says which image failed, and only then opens the game", async () => {
    stubFetch((url) => (url.endsWith("/api/games") ? json({ code: "482913", hostKey: "k" }, 201) : new Response(null, { status: 413 })));
    const { onCreated } = renderUpload();
    await chooseFile("circles.json", JSON.stringify(withImage));
    await userEvent.upload(await screen.findByLabelText("Attach images"), new File(["png"], "circle.png", { type: "image/png" }));
    await userEvent.click(await screen.findByRole("button", { name: "Create game" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The game was created, but this image failed to upload: circle.png.");
    expect(onCreated).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Open the game anyway" }));
    expect(onCreated).toHaveBeenCalledWith({ code: "482913", hostKey: "k", title: "Quadratics practice" });
  });
});

describe("formula check", () => {
  it("warns about a formula KaTeX can't parse, naming the question and answer, and still allows Create", async () => {
    renderUpload();
    const typo = structuredClone(validQuiz);
    typo.questions[0]!.answers![1] = { text: "$\\frac{1}{$" };
    await chooseFile("typo.json", JSON.stringify(typo));

    const warnings = await screen.findByRole("status", { name: "Formula warnings" });
    expect(within(warnings).getByRole("heading")).toHaveTextContent("1 formula has a typo");
    expect(within(warnings).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Question 1, answer 2: the formula `\\frac\{1\}\{` has a typo \(.+\)$/),
    ]);
    expect(screen.getByRole("button", { name: "Create game" })).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("stays quiet when every formula renders", async () => {
    renderUpload();
    await chooseFile("good.json", JSON.stringify(validQuiz));
    expect(await screen.findByRole("button", { name: "Create game" })).toBeEnabled();
    // KaTeX loads on demand; wait until the preview has rendered a formula with it.
    await vi.waitFor(() => expect(document.querySelector(".katex")).not.toBeNull());
    expect(screen.queryByRole("status", { name: "Formula warnings" })).not.toBeInTheDocument();
  });
});
