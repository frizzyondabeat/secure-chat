/**
 * @vitest-environment jsdom
 */
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import '@testing-library/jest-dom/vitest';
import { NewChatModal } from "./NewChatModal";

// Mock matchMedia for Radix UI / motion (often needed)
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(), // Deprecated
    removeListener: vi.fn(), // Deprecated
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

const mockContacts = [
  { id: "1", name: "Alice Smith" },
  { id: "2", name: "Bob Jones" },
  { id: "3", name: "Charlie Brown" },
];

describe("NewChatModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders nothing when isOpen is false", () => {
    const { queryByRole } = render(
      <NewChatModal isOpen={false} onClose={vi.fn()} onStartChat={vi.fn()} />
    );
    expect(queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders modal with accessibility attributes when isOpen is true", async () => {
    render(
      <NewChatModal isOpen={true} onClose={vi.fn()} onStartChat={vi.fn()} />
    );
    
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby", "new-chat-modal-title");

    const title = screen.getByRole("heading", { name: /new message/i });
    expect(title).toHaveAttribute("id", "new-chat-modal-title");
  });

  it("closes modal when clicking close button", async () => {
    const handleClose = vi.fn();
    const user = userEvent.setup();
    render(
      <NewChatModal isOpen={true} onClose={handleClose} onStartChat={vi.fn()} />
    );

    const closeBtn = screen.getByRole("button", { name: /close modal/i });
    await user.click(closeBtn);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it("filters contacts accurately based on search input", async () => {
    const user = userEvent.setup();
    render(
      <NewChatModal
        isOpen={true}
        onClose={vi.fn()}
        onStartChat={vi.fn()}
        contacts={mockContacts}
      />
    );

    // Initial state: all contacts shown
    expect(screen.getByText("Alice Smith")).toBeInTheDocument();
    expect(screen.getByText("Bob Jones")).toBeInTheDocument();
    expect(screen.getByText("Charlie Brown")).toBeInTheDocument();

    // Type in search box
    const searchInput = screen.getByRole("textbox", { name: /search contacts/i });
    await user.type(searchInput, "bob");

    // Only Bob should be visible
    expect(screen.queryByText("Alice Smith")).not.toBeInTheDocument();
    expect(screen.getByText("Bob Jones")).toBeInTheDocument();
    expect(screen.queryByText("Charlie Brown")).not.toBeInTheDocument();

    // Clear search
    await user.clear(searchInput);
    expect(screen.getByText("Alice Smith")).toBeInTheDocument();
  });

  it("selects multiple contacts and calls onStartChat with correct IDs", async () => {
    const handleStartChat = vi.fn();
    const handleClose = vi.fn();
    const user = userEvent.setup();
    
    // Mock navigator.vibrate
    Object.assign(navigator, { vibrate: vi.fn() });

    render(
      <NewChatModal
        isOpen={true}
        onClose={handleClose}
        onStartChat={handleStartChat}
        contacts={mockContacts}
      />
    );

    const startBtn = screen.getByRole("button", { name: /start chat/i });
    
    // Start button should be disabled initially
    expect(startBtn).toBeDisabled();

    // Select Alice
    const aliceOption = screen.getByRole("option", { name: /Alice Smith/i });
    await user.click(aliceOption);

    // Start button should be enabled now
    expect(startBtn).not.toBeDisabled();
    
    // Check aria-selected
    expect(aliceOption).toHaveAttribute("aria-selected", "true");
    
    // Select Bob
    const bobOption = screen.getByRole("option", { name: /Bob Jones/i });
    await user.click(bobOption);

    // Click Start Chat
    await user.click(startBtn);

    expect(handleStartChat).toHaveBeenCalledWith(["1", "2"]);
    expect(handleClose).toHaveBeenCalled(); // Should close after starting
    expect(navigator.vibrate).toHaveBeenCalledWith(50); // Haptic feedback
  });

  it("shows empty state when no contacts match search", async () => {
    const user = userEvent.setup();
    render(
      <NewChatModal
        isOpen={true}
        onClose={vi.fn()}
        onStartChat={vi.fn()}
        contacts={mockContacts}
      />
    );

    const searchInput = screen.getByRole("textbox", { name: /search contacts/i });
    await user.type(searchInput, "xyznonexistent");

    expect(screen.getByText("No contacts found")).toBeInTheDocument();
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });
});
