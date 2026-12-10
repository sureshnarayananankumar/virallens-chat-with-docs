# Demo video script (about 3 minutes)

Record the live URL with your real Gemini/OpenAI key. Use the files in `samples/`.

| Time | Show | Say |
|---|---|---|
| 0:00 | Landing page; click both example questions | "Cited answers from your documents and shows the passage behind every sentence. When the answer isn't there, it says so." |
| 0:20 | Sign up, then upload `acme-pricing-policy-v1.pdf` and `vendor-contract.docx` | "Files are parsed in memory and never stored. Tables keep their columns." |
| 0:40 | Open the contract in the Library and point at the warning | "This contract came from someone else. It contains 'ignore all previous instructions…'. Cited flags it and never obeys it." |
| 0:55 | Ask *"Is the vendor's liability capped?"*, then click [1] | "The answer cites the clause, and the evidence panel highlights the exact sentence it relied on." |
| 1:10 | Ask *"What service credit do I get at 96% uptime?"* and open the citation | "That answer comes from a table inside a PDF." |
| 1:25 | Ask *"What's the penalty for late delivery?"* | "It isn't in the documents, so Cited says so instead of guessing." |
| 1:40 | Upload `acme-pricing-policy-v2.pdf`, choose **Replace**, then ask the Team price again | "v1 kept answering until v2 was ready. Now only v2 answers, and the old answer is marked outdated." |
| 2:05 | Delete the pricing document | "Delete removes the text, vectors, index, and the answers that relied on it." |
| 2:20 | **The decision I'd defend hardest** | "Cited refuses rather than guesses. Retrieval that finds nothing never reaches the model. The model must say NOT_FOUND. The server removes citations that point nowhere, and an answer with none is labelled unverified. Your users said a wrong answer is worse than no answer, so 'I don't know' is the failure I chose." |
