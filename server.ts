// server.ts - Working Deno server
Deno.serve((req) => {
  const url = new URL(req.url);
  const path = url.pathname;
  
  console.log(`${new Date().toISOString()} - ${req.method} ${path}`);
  
  // Home route
  if (path === "/") {
    return new Response(
      `<html>
        <body>
          <h1>🚀 Deno Server is Running!</h1>
          <p>Try these routes:</p>
          <ul>
            <li><a href="/api/hello">/api/hello</a></li>
            <li><a href="/api/time">/api/time</a></li>
          </ul>
        </body>
      </html>`,
      { headers: { "Content-Type": "text/html" } }
    );
  }
  
  // API route: /api/hello
  if (path === "/api/hello") {
    return new Response(
      JSON.stringify({ message: "Hello from Deno!" }),
      { headers: { "Content-Type": "application/json" } }
    );
  }
  
  // API route: /api/time
  if (path === "/api/time") {
    return new Response(
      JSON.stringify({ 
        time: new Date().toISOString(),
        timestamp: Date.now()
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  }
  
  // 404 Not Found
  return new Response("404 - Page not found", { status: 404 });
});

console.log("🦕 Deno server running at http://localhost:8080");