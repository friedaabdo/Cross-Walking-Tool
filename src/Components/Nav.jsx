import { Link } from "react-router-dom";
import "./Nav.css";

// Search and Login are hidden until those pages exist (they led to the 404 page).
function Nav() {
  return (
    <nav id="nav">
      <Link to="/">Home</Link>
      <Link to="/create-template">Create Template</Link>
      <Link to="/templates">Templates</Link>
    </nav>
  );
}

export default Nav;
