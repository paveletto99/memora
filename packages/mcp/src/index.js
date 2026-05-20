#!/usr/bin/env node
import { McpServer, StdioServerTransport } from '@modelcontextprotocol/server';
import { z } from 'zod';
const server = new McpServer({ name: 'memora', version: '1.0.0' });
server.registerTool('greet', {
    description: 'Greet someone by name',
    inputSchema: z.object({ name: z.string() }),
}, async ({ name }) => ({
    content: [{ type: 'text', text: `Hello, ${name}!` }],
}));
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
}
main();
