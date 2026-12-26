---
title: "Amazon API Gateway in the browser"
description: "How to find why API Gateway calls fail in aws-analyzer: the API list, why a request got a 403, 502 or 504, a test call, a check of every route, and what changed."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/apigateway.svg" alt="" width="32" height="32"> Amazon API Gateway</p>

# Find out why an API call failed

Every API with its errors, slowest calls and who can call it. Paste an error and see which of the six gates stopped the request.
{ .lede }

## Every API, at a glance { #apis }

API Gateway opens on one list of every REST, HTTP and WebSocket API in the region, the failing and open ones first, with how close each comes to its time limit.
{ .gist }

![API Gateway's API list in the browser: 6 APIs, 3 REST, 2 HTTP and 1 WebSocket, 3 worth a look, about $58 a month; a banner saying orders-api's /orders/{id} runs out of time, with Open orders-api; a search box and the views All, Failing, Open to anyone, Near time limit, No access log and Not used; a line per API, problems first, each with its kind, stages and who may call it, a status pill, its calls a day, the share of 5xx, how close its slowest calls come to the time limit and its cost: orders-api Failing with 5 s to spare and most of the bill, partner-api Open to anyone with none on 2 routes, chat-ws and reports-api with no access log, search-api Healthy, legacy-v1 Not used](../images/browser-apis-light.webp#only-light){ width="1157" height="889" loading=lazy }
![API Gateway's API list in the browser: 6 APIs, 3 REST, 2 HTTP and 1 WebSocket, 3 worth a look, about $58 a month; a banner saying orders-api's /orders/{id} runs out of time, with Open orders-api; a search box and the views All, Failing, Open to anyone, Near time limit, No access log and Not used; a line per API, problems first, each with its kind, stages and who may call it, a status pill, its calls a day, the share of 5xx, how close its slowest calls come to the time limit and its cost: orders-api Failing with 5 s to spare and most of the bill, partner-api Open to anyone with none on 2 routes, chat-ws and reports-api with no access log, search-api Healthy, legacy-v1 Not used](../images/browser-apis-dark.webp#only-dark){ width="1157" height="889" loading=lazy }

The API list on demo data, orders-api first.
{ .muted }

A line per API: its name, kind, stages and who may call it (an authorizer, IAM, an API key, or *none* in red when a route lets anyone in), its status in a word or two (Failing, Open to anyone, Near time limit, Not used, Refuses callers, Untraced or Healthy), then its calls a day over the last 7 days, the share that were server errors, a bar of its slowest calls (p95) against how long API Gateway waits for a backend (29 s for REST, 30 s for HTTP), and what it costs a month. A WebSocket API has no such limit, so its bar says so.

The worst API's first warning sits above the list in a sentence, with a link to its page. It reads in two steps, so the names show at once: first the APIs, their routes and stages, then CloudWatch's numbers. The server keeps what it read for 5 minutes; ↻ Read again reads it afresh. It reads the server's own region, the one each API's page reads.

- **The views** show all of them, and, when any is, the failing ones, those open to anyone, those near their time limit, those that keep no access log and those no one called.
- **The search** keeps the APIs with every word you type in their name, ID, kind, description, stages, who may call them or the Lambda functions behind them.
- **A click on a column** sorts by it, the worst first; again, the other way. The list starts problems first.
- **A click on a line** opens the API's own page, on its Overview. Its *Errors*, *Performance*, *Calls*, *Routes* and *Stages* are tabs there, and so are four that help when something fails.

## Find out why an API call failed { #api-why }

Tell Nim what the caller saw. It shows where the call stopped, says which reason it is, and gives you the command that fixes it.
{ .gist }

![An API's Why it failed tab: Nim, stormy, saying It isn't about a token: GET /orders/{id}/items isn't on prod yet, with questions to ask it; a box to paste what the caller saw beside the errors to pick from, 403 Missing Authentication Token picked; six gates a call goes through, stopped at the first, Address; and every reason for the error checked, the route never deployed to prod marked This is it with the create-deployment command, the others ruled out or left open](../images/browser-api-why-light.webp#only-light){ width="1236" height="1547" loading=lazy }
![An API's Why it failed tab: Nim, stormy, saying It isn't about a token: GET /orders/{id}/items isn't on prod yet, with questions to ask it; a box to paste what the caller saw beside the errors to pick from, 403 Missing Authentication Token picked; six gates a call goes through, stopped at the first, Address; and every reason for the error checked, the route never deployed to prod marked This is it with the create-deployment command, the others ruled out or left open](../images/browser-api-why-dark.webp#only-dark){ width="1236" height="1547" loading=lazy }

A 403 about a token that isn't about a token, on demo data.
{ .muted }

Every call goes through six gates, in this order: its **address** (does the stage have the route?), the **firewall**, the **sign-in**, the **limits**, the **backend**, and the **answer**. An error means one of them stopped it, and API Gateway's messages often name the wrong one. So an API's page has a tab for each question you'd ask:

- **Why it failed**: paste a response, a browser's CORS error, a curl or a request ID, or pick the error from the list. Each reason for it is checked against the API's settings and access log: *This is it*, *Likely*, *Ruled out* or *Can't tell*. Before you ask, the gates show where the last day's calls stopped. What you paste isn't saved.
- **Test**: pick a route, fill in what it needs and press *Send*. Nim walks the call through the gates, then shows what came back, where the time went and what the Lambda function logged.
- **Check-up**: every route at every check, from the settings alone: is it deployed, who gets in, may API Gateway run its function, can the function outlast the API's wait, can a web page read its errors. *Call the safe routes* then sends one GET to each route that needs nothing filled in.
- **What changed**: server errors a day with each deployment and function change marked on it, the edits not deployed yet, and how two stages differ.

![An API's Test tab: the routes to pick from on the left, POST and DELETE marked checked only, with a query, a token that Nim says is good for another 24 minutes, and Send; on the right Nim, sunny, saying 200: it works, the six gates all green with Nim standing at the answer, what came back as JSON, where its time went and the lines orders-read logged for the call](../images/browser-api-test-light.webp#only-light){ width="1236" height="1464" loading=lazy }
![An API's Test tab: the routes to pick from on the left, POST and DELETE marked checked only, with a query, a token that Nim says is good for another 24 minutes, and Send; on the right Nim, sunny, saying 200: it works, the six gates all green with Nim standing at the answer, what came back as JSON, where its time went and the lines orders-read logged for the call](../images/browser-api-test-dark.webp#only-dark){ width="1236" height="1464" loading=lazy }

A test call that worked, and the Lambda run behind it.
{ .muted }

!!! tip "Worth knowing"
    A test call is a real one: your backend runs, and it's billed and logged like any other. Only GET, HEAD and OPTIONS are ever sent, once per press or 10 times if you pick that. A route that can change data is checked from its settings instead, with the curl command to run yourself. The token you paste goes to your own API with that call; it isn't saved, logged or put in the address.
