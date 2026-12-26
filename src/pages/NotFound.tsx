import { useLocation } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <div className="relative z-10 min-h-screen flex items-center justify-center bg-background">
      <div className="text-center px-6 py-10 rounded-xl border border-border bg-card/80">
        <h1 className="text-2xl font-semibold mb-4 text-foreground">404</h1>
        <p className="text-xl text-muted-foreground mb-4">This page does not exist</p>
        <a href="/" className="text-primary hover:text-primary/80 underline">
          Go to the start page
        </a>
      </div>
    </div>
  );
};

export default NotFound;
