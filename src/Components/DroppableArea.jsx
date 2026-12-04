import { useDroppable } from "@dnd-kit/react";
import { pointerIntersection } from "@dnd-kit/collision";
import "./DroppableArea.css";

// A Matches box on the crosswalk page. A drop only counts when the pointer itself is inside the box. (The library's default
// also counts a drop when the dragged card's outline merely overlaps the box, so letting go over the course outcome or
// Notes column next to it would add a match.)
function DroppableArea({ id, children }) {
    const { ref } = useDroppable({ id, collisionDetector: pointerIntersection });

    return (
        <div ref={ref} className="droppable-area">
            {children}
        </div>
    );
}

export default DroppableArea;
