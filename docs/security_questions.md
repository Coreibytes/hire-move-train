# A bank security lead's questions, answered from TechWolf's public documentation

Every answer below is taken from a public TechWolf page and linked. Where the page does not say, the answer says so. (Unofficial practice document; not a TechWolf statement.)

| Question the security lead asks | Answer from the public docs | Source |
| --- | --- | --- |
| Can an AI assistant connected through TechWolf change or delete HR data? | No. Every MCP connector tool only reads; nothing can be created, changed, deleted or sent. | [MCP connector security](https://docs.techwolf.ai/agent-integrations/mcp-connector/security) |
| Does our data train a TechWolf model when staff use AI tools on it? | The AI model belongs to the customer's AI tool; nothing passing through the connector trains a TechWolf model. | same |
| How does a user authenticate, and can TechWolf see passwords? | Users sign in with the organisation's SSO; the AI tool receives a one-hour token for that person, never a password. | same |
| Who can see what? | Every call checks the person's TechWolf Agent role and their Console data access; users see only what they can already see in the Console. | same; [MCP connector tools](https://docs.techwolf.ai/agent-integrations/mcp-connector/mcp-connector-tools) |
| Where does the data live? | The connector runs on AWS in the region holding the customer's data (EU, US or Canada). | security page |
| What does TechWolf log, and for how long? | A record of each call (tool, inputs, a one-sentence reason), never its results; kept for 400 days. The conversation stays with the AI tool. | same |
| What about market searches leaving the region? | Searches go to TechWolf's US-hosted index of public postings; if the customer's data is in the US it stays in region, otherwise only the search terms leave, with no identity attached. | same |
| How do we switch it off? | Remove a person's TechWolf Agent role, or ask TechWolf to disable the connector for the whole organisation. | same |
| Which certifications can we rely on? | ISO/IEC 27001, ISO/IEC 42001 (AI management), SOC 2 Type 1 and Type 2; reports on request at trust.techwolf.ai. | same; [Working at TechWolf](https://www.techwolf.ai/company/working-at-techwolf) |
| What personal data do the files carry? | The published Employee Baseline has four columns: employee_id, assigned_position, organisational_unit_id, active. No name field. Other files reference the ID. | [Employees specification](https://developers.techwolf.ai/integrations/datasource-integrations/non-standard-datasource-integrations/employees) |
| Is the data encrypted in transit and at rest? | The security page for the connector does not state encryption details. Ask for the trust-center documentation. | security page (not stated) |
| Does the tool make employment decisions? | In this engagement, no: it produces a shortlist that managers and the people themselves answer, and the HR lead approves. A tool that ranks employees for a move may fall under NYC Local Law 144 (bias audit and notices); the bank's lawyers decide. | [NYC DCWP, Local Law 144](https://www.nyc.gov/site/dca/about/automated-employment-decision-tools.page) |
