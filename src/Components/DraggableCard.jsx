import { useDraggable } from "@dnd-kit/react";
import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faDownLeftAndUpRightToCenter, faUpRightAndDownLeftFromCenter } from "@fortawesome/free-solid-svg-icons";
import { splitOutcomeDisplayParts } from "../utils/outcomeText";
import WeightControl from "./WeightControl.jsx";
import { weightClassName } from "../utils/matchScore";
import "./DraggableCard.css";
import "./OutcomeRich.css";

const COLLAPSED_CARD_HEIGHT = 150;

function DraggableCard({ id, className, line, category, weight }) {
    const { ref, attributes, listeners, isDragging } = useDraggable({ id });
    const wrapperRef = useRef(null);
    const cardRef = useRef(null);
    const buttonRef = useRef(null);
    const [hasOverflow, setHasOverflow] = useState(false);
    const [isExpanded, setIsExpanded] = useState(false);
    const [expandedRect, setExpandedRect] = useState({ left: 0, top: 0, width: 0 });

    const { bullets, heading, statementBody } = splitOutcomeDisplayParts(line);

    useEffect(() => {
        if (!cardRef.current) {
            return;
        }

        const element = cardRef.current;

        const checkOverflow = () => {
            setHasOverflow(element.scrollHeight > COLLAPSED_CARD_HEIGHT + 1);
        };

        checkOverflow();

        const resizeObserver = new ResizeObserver(checkOverflow);
        resizeObserver.observe(element);
        window.addEventListener("resize", checkOverflow);

        return () => {
            resizeObserver.disconnect();
            window.removeEventListener("resize", checkOverflow);
        };
    }, [line]);

    // While expanded, the card floats over the page at a fixed position. It closes on a click outside it, on Escape, when
    // the page or the card row scrolls (it would drift away from its slot), and when it starts being dragged.
    useEffect(() => {
        if (!isExpanded) {
            return;
        }

        const close = () => setIsExpanded(false);
        const handlePointerDown = (event) => {
            if (!cardRef.current?.contains(event.target) && !buttonRef.current?.contains(event.target)) {
                close();
            }
        };
        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                close();
                buttonRef.current?.focus();
            }
        };
        const handleScroll = (event) => {
            // Scrolling inside the expanded card itself is fine.
            if (!cardRef.current?.contains(event.target)) {
                close();
            }
        };

        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        window.addEventListener("scroll", handleScroll, true);

        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("scroll", handleScroll, true);
        };
    }, [isExpanded]);

    // Dragging an expanded card closes it for good (it doesn't reopen after the drop).
    if (isDragging && isExpanded) {
        setIsExpanded(false);
    }

    const expanded = isExpanded && !isDragging;

    const setCardRefs = (node) => {
        cardRef.current = node;
        ref(node);
    };

    const toggleExpanded = () => {
        if (expanded) {
            setIsExpanded(false);
            return;
        }

        const rect = wrapperRef.current.getBoundingClientRect();
        setExpandedRect({ left: rect.left, top: rect.top, width: rect.width });
        setIsExpanded(true);
    };

    return (
        <div
            ref={wrapperRef}
            className={`draggable-card-wrapper ${className ?? ""} ${hasOverflow ? "draggable-card-wrapper-overflow" : ""}`}
            style={{
                "--expanded-left": `${expandedRect.left}px`,
                "--expanded-top": `${expandedRect.top}px`,
                "--expanded-width": `${expandedRect.width}px`,
            }}
        >
            <div
                ref={setCardRefs}
                className={`draggable-card-item ${className ?? ""} ${weightClassName(weight)} ${hasOverflow ? "draggable-card-has-overflow" : ""} ${expanded ? "draggable-card-expanded" : ""}`}
                {...attributes}
                {...listeners}
            >
                <div className="draggable-card-content outcome-rich-content">
                    <WeightControl weight={weight} />
                    {category || heading ? (
                        <div className="outcome-rich-heading">
                            <strong>{category || heading}</strong>
                        </div>
                    ) : null}
                    {statementBody ? <span className="outcome-rich-statement">{statementBody}</span> : null}
                    {bullets.length > 0 ? (
                        <ul className="outcome-rich-bullets">
                            {bullets.map((bullet, index) => (
                                <li key={`${id}-bullet-${index}`}>{bullet}</li>
                            ))}
                        </ul>
                    ) : null}
                </div>
            </div>

            {/* Outside the draggable card, so pressing it never starts a drag; it sits over the card's top-right corner. */}
            {hasOverflow ? (
                <button
                    ref={buttonRef}
                    type="button"
                    className={`card-expand-button ${expanded ? "is-expanded" : ""}`}
                    onClick={toggleExpanded}
                    aria-expanded={expanded}
                    aria-label={expanded ? "Collapse this outcome" : "Show the full outcome"}
                    title={expanded ? "Collapse" : "Show the full outcome"}
                >
                    <FontAwesomeIcon icon={expanded ? faDownLeftAndUpRightToCenter : faUpRightAndDownLeftFromCenter} />
                </button>
            ) : null}
        </div>
    );
}

export default DraggableCard;
