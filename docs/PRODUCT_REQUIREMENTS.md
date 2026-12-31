# SOLVIA AI — Product Requirements (Phase 0)

## 1. Product Vision
**SOLVIA AI** is an AI-powered personal and small-business problem-solving SaaS built first for the Philippines (PHP currency, `Asia/Manila` timezone, English / Filipino / Taglish) and architected for future international expansion.

> "Tell the AI what happened. SOLVIA organizes it, explains it and helps you decide what to do next."

## 2. Core Workspaces
1. **Personal Desk** (`/app/personal`): Tasks, reminders, personal expense records, private documents, and a Personal AI Assistant.
2. **Business Desk** (`/app/business`): Sales transactions, business expenses, inventory with low-stock alerts, minimal customer records, daily/weekly recorded summaries, and an AI Business Assistant.

Both desks share the underlying AI and authentication infrastructure while maintaining **strict workspace data isolation**.

## 3. Human-in-the-Loop Safeguards
- AI-proposed financial or task operations (e.g., *"I sold 8 drinks for 85 pesos each"*) must always render a confirmation card with **Confirm**, **Edit**, and **Cancel** actions before saving.
- Business summaries label `Sales minus recorded expenses` accurately and never present it as official accounting profit, net income, or BIR-compliant tax invoices.
- High-stakes tax, legal, medical, and investment prompts attach explicit non-professional disclaimers.
