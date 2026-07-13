require('dotenv').config();
const express = require('express');
const { Octokit } = require('@octokit/rest');
const { OpenAI } = require('openai');

const app = express();
app.use(express.json());

// Initialize API Clients
const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Reusable Prompt Template for AI Consistency
const SYSTEM_PROMPT = `You are a Senior Software Engineer acting as an AI Code Reviewer. 
Analyze the provided GitHub Pull Request diff. 
Provide automated feedback focused strictly on:
1. Security vulnerabilities
2. Code readability and maintainability
3. Performance optimizations

Keep your review concise, professional, and formatted in Markdown. If the code looks perfect, say "LGTM! (Looks Good To Me) No major issues found."`;

// --- WEBHOOK ENDPOINT ---
app.post('/webhook', async (req, res) => {
    // 1. Verify the event is a Pull Request
    const event = req.headers['x-github-event'];
    const { action, pull_request, repository } = req.body;

    if (event === 'ping') return res.status(200).send('Webhook received!');
    
    // We only want to trigger the AI when a PR is opened or updated
    if (event !== 'pull_request' || (action !== 'opened' && action !== 'synchronize')) {
        return res.status(200).send('Event ignored.');
    }

    const owner = repository.owner.login;
    const repo = repository.name;
    const prNumber = pull_request.number;

    try {
        console.log(`Analyzing PR #${prNumber} in ${owner}/${repo}...`);

        // 2. Fetch the Code Diff (The actual changed code)
        const diffResponse = await octokit.rest.pulls.get({
            owner,
            repo,
            pull_number: prNumber,
            mediaType: { format: 'diff' } // Requests the raw diff string
        });
        
        const prDiff = diffResponse.data;

        // 3. Send Diff to OpenAI for Analysis
        const completion = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [
                { role: "system", content: SYSTEM_PROMPT },
                { role: "user", content: `Here is the git diff for the PR:\n\n${prDiff}` }
            ]
        });

        const aiReview = completion.choices[0].message.content;

        // 4. Post the AI's Review as a Comment on the GitHub PR
        await octokit.rest.issues.createComment({
            owner,
            repo,
            issue_number: prNumber,
            body: `### 🤖 AI Code Review\n\n${aiReview}`
        });

        console.log(`Review successfully posted to PR #${prNumber}`);
        res.status(200).send('Review generated and posted.');

    } catch (error) {
        console.error('Error processing PR:', error.message);
        res.status(500).send('Failed to process webhook.');
    }
});

const PORT = process.env.PORT || 6000;
app.listen(PORT, () => {
    console.log(`AI Code Reviewer Webhook Server running on port ${PORT}`);
});