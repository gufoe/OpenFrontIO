import { getApiBase } from "../../src/client/ApiBase";
import { ClientEnv } from "../../src/client/ClientEnv";
import * as LocalPage from "../../src/client/LocalPage";

describe("getApiBase on a dev server", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(ClientEnv, "jwtAudience").mockReturnValue("localhost");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is the local API when the page is local", () => {
    expect(getApiBase()).toBe("http://localhost:8787");
  });

  it("never asks a visitor's own machine when the page is public", () => {
    vi.spyOn(LocalPage, "isLocalPage").mockReturnValue(false);
    expect(getApiBase()).toBe("https://localhost:1");
    localStorage.setItem("apiHost", "https://api.example");
    expect(getApiBase()).toBe("https://api.example");
  });
});
